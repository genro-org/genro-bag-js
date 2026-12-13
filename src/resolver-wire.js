// Copyright 2026 Softwell S.r.l. - SPDX-License-Identifier: Apache-2.0

import { sign, verifyBytes } from '@genrojs/toolbox';
import { unzlibSync, zlibSync } from 'fflate';
import { BagResolver } from './resolver.js';

/**
 * Python-compatible resolver descriptions for TYTX, JSON and XML.
 * Registration is explicit: adapters translate parameters between runtimes.
 * Decoders must construct inert BagResolvers, never perform resolution or I/O.
 * Unknown descriptions and signed tokens become ServerSideResolver instances
 * and travel unchanged. A browser does not authenticate signed tokens;
 * verification belongs to the server. Without a key, a signed token is never
 * used to instantiate a client-side resolver.
 *
 * Translation of genro_bag/_resolver_wire.py. With a key, the description is
 * compressed with zlib and signed with @genrojs/toolbox sign(); decoding with
 * a key verifies and decompresses it.
 */
export const RESOLVER_MARKER = '::RSLV:';
const SIGNED_TOKEN = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*\.[A-Za-z0-9_-]+$/;
const registrations = new Map();
const classes = new Map();
const serverPayloads = new WeakMap();
const encoder = new TextEncoder();
const decoder = new TextDecoder();
// Maps to the Python ContextVar _encode_sign_key: set only during signResolvers().
let encodeSignKey = null;

export class BagSerializationError extends Error {
    constructor(message) {
        super(message);
        this.name = 'BagSerializationError';
    }
}

/** Read the description of a payload for its cache policy only; never trusted. */
function cachePolicy(payload) {
    const body = payload.slice(RESOLVER_MARKER.length);
    let kwargs = {};
    try {
        const json = SIGNED_TOKEN.test(body)
            ? decoder.decode(unzlibSync(b64Decode(body.slice(0, body.indexOf('.')))))
            : body;
        kwargs = JSON.parse(json).kwargs ?? {};
    } catch {
        // An unreadable description keeps the default policy: no cache.
    }
    const cacheTime = typeof kwargs.cache_time === 'number' ? kwargs.cache_time : 0;
    const readOnly = typeof kwargs.read_only === 'boolean' ? kwargs.read_only : cacheTime === 0;
    return { cacheTime, readOnly };
}

function b64Decode(text) {
    const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(-text.length & 3));
    return Uint8Array.from(binary, char => char.charCodeAt(0));
}

/**
 * A server resolver: its description travels unchanged and runs on the server.
 * load() sends the exact payload through the transport set with setTransport();
 * the server rebuilds and runs the resolver and answers its value. The cache
 * policy (cache_time, read_only) is read from the description, as legacy
 * GenroPy reads cacheTime; it affects only the client cache.
 */
export class ServerSideResolver extends BagResolver {
    static #transport = null;

    /**
     * Set the function that runs a server resolver: transport(payload, kwargs)
     * returns the value or a Promise of it. Gramlot sets it to the page RPC.
     */
    static setTransport(transport) {
        if (transport !== null && typeof transport !== 'function') {
            throw new TypeError('ServerSideResolver.setTransport requires a function or null');
        }
        ServerSideResolver.#transport = transport;
    }

    constructor(payload) {
        super({ asBag: false, ...cachePolicy(payload) });
        serverPayloads.set(this, payload);
    }

    get payload() {
        return serverPayloads.get(this);
    }

    load(kwargs) {
        const transport = ServerSideResolver.#transport;
        if (transport === null) {
            throw new BagSerializationError('No transport for ServerSideResolver; set one with setTransport()');
        }
        return transport(this.payload, kwargs);
    }
}

/**
 * Sign the resolvers of every Bag written through the TYTX registry while fn
 * runs. Maps to the Python context manager sign_resolvers(key, expires_in):
 * fn is the body of the with-block and must be synchronous.
 */
export function signResolvers(key, fn, expiresIn = null) {
    if (!key) throw new RangeError('signResolvers requires a non-empty key');
    const previous = encodeSignKey;
    encodeSignKey = [key, expiresIn];
    try {
        return fn();
    } finally {
        encodeSignKey = previous;
    }
}

/** The [key, expiresIn] of the active signResolvers() call, or null. */
export function activeSignKey() {
    return encodeSignKey;
}

// Maps to the Python ContextVar _decode_sign_key: set only during Bag.fromTytx().
let decodeSignKey = null;

/** Run fn with the key that Bag.fromTytx() gives to nested TYTX Bag payloads. */
export function withDecodeSignKey(key, fn) {
    const previous = decodeSignKey;
    decodeSignKey = key;
    try {
        return fn();
    } finally {
        decodeSignKey = previous;
    }
}

/** The key of the active Bag.fromTytx() call, or null. */
export function activeDecodeSignKey() {
    return decodeSignKey;
}

/**
 * Register a JS counterpart for a Python module/class pair.
 * encode(resolver) returns {args, kwargs}: args replaces the empty args of
 * resolver.serialize(), kwargs values replace or add to its kwargs.
 * decode({args, kwargs}) returns an inert instance of cls. Names are wire
 * identifiers, not imports.
 */
export function registerResolver(cls, { module, name, encode, decode }) {
    if (!(cls.prototype instanceof BagResolver) || cls === ServerSideResolver
        || typeof module !== 'string' || !module || typeof name !== 'string' || !name
        || typeof encode !== 'function' || typeof decode !== 'function') {
        throw new TypeError('registerResolver requires a BagResolver subclass, module, name and adapters');
    }
    const key = JSON.stringify([module, name]);
    if (registrations.has(key) && registrations.get(key).cls !== cls) {
        throw new TypeError(`Resolver ${module}.${name} is already registered`);
    }
    if (classes.has(cls) && classes.get(cls).key !== key) {
        throw new TypeError('A resolver class cannot own two wire identities');
    }
    const entry = { cls, module, name, encode, decode, key };
    registrations.set(key, entry);
    classes.set(cls, entry);
}

function validateDescription(data) {
    if (!data || typeof data !== 'object' || Array.isArray(data)
        || typeof data.resolver_module !== 'string' || typeof data.resolver_class !== 'string'
        || !Array.isArray(data.args ?? []) || !data.kwargs
        || typeof data.kwargs !== 'object' || Array.isArray(data.kwargs)) {
        throw new BagSerializationError('Invalid resolver description');
    }
}

function validateJson(value, parents = new Set()) {
    if (value === null || typeof value === 'string' || typeof value === 'boolean') return;
    if (typeof value === 'number' && Number.isFinite(value)) return;
    if (typeof value !== 'object' || parents.has(value)
        || (!Array.isArray(value) && Object.getPrototypeOf(value) !== Object.prototype
            && Object.getPrototypeOf(value) !== null)) {
        throw new BagSerializationError('Resolver parameters must be JSON data; callbacks cannot travel');
    }
    parents.add(value);
    for (const child of Object.values(value)) validateJson(child, parents);
    parents.delete(value);
}

/**
 * Encode a resolver as a ::RSLV: marked string. The description is the one
 * of Python BagResolver.serialize: kwargs holds every parameter, defaults
 * included, with the Python names. With a key, the description is
 * compressed with zlib and signed. A ServerSideResolver keeps its payload.
 */
export function encodeResolver(resolver, key = null, expiresIn = null) {
    if (serverPayloads.has(resolver)) return serverPayloads.get(resolver);
    const entry = classes.get(resolver.constructor);
    if (!entry) throw new BagSerializationError(`Unregistered resolver: ${resolver.constructor.name}`);
    // Every parameter of the resolver (BagResolver.serialize), then what the
    // adapter translates: an adapter key replaces the value at its place.
    const serialized = resolver.serialize();
    const parameters = entry.encode(resolver);
    const data = {
        resolver_module: entry.module, resolver_class: entry.name,
        args: parameters.args ?? serialized.args,
        kwargs: { ...serialized.kwargs, ...(parameters.kwargs ?? {}) },
    };
    validateDescription(data);
    validateJson(data);
    let payload = JSON.stringify(data);
    if (key) payload = sign(zlibSync(encoder.encode(payload)), key, expiresIn);
    return RESOLVER_MARKER + payload;
}

/**
 * Rebuild a resolver from a marked string, inert. Anything unmarked returns
 * null. With a key, a valid signature is required (SignatureError otherwise),
 * the payload is decompressed and its class must be registered. Without a
 * key, a signed token or an unregistered class becomes a ServerSideResolver.
 */
export function decodeResolver(value, key = null) {
    if (typeof value !== 'string' || !value.startsWith(RESOLVER_MARKER)) return null;
    let payload = value.slice(RESOLVER_MARKER.length);
    if (key) {
        payload = decoder.decode(unzlibSync(verifyBytes(payload, key)));
    } else if (SIGNED_TOKEN.test(payload)) {
        // Preserve the exact signed token. Never trust its contents in the browser.
        return new ServerSideResolver(value);
    }
    let data;
    try { data = JSON.parse(payload); }
    catch { throw new BagSerializationError('Invalid resolver JSON or signed token'); }
    validateDescription(data);
    const entry = registrations.get(JSON.stringify([data.resolver_module, data.resolver_class]));
    if (!entry) {
        if (key) {
            throw new BagSerializationError(
                `Unregistered resolver: ${data.resolver_module}.${data.resolver_class}`);
        }
        return new ServerSideResolver(value);
    }
    const resolver = entry.decode({ args: data.args ?? [], kwargs: data.kwargs });
    if (!(resolver instanceof entry.cls)) {
        throw new BagSerializationError('Resolver decoder returned an incompatible instance');
    }
    return resolver;
}

export function encodeAttrs(attr, key = null, expiresIn = null) {
    return Object.fromEntries(Object.entries(attr || {}).map(([name, value]) =>
        [name, value instanceof BagResolver ? encodeResolver(value, key, expiresIn) : value]));
}

export function decodeAttrs(attr, key = null) {
    return Object.fromEntries(Object.entries(attr || {}).map(([name, value]) =>
        [name, decodeResolver(value, key) ?? value]));
}
