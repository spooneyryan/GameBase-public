// Minimal fakes. Deliberately not a DOM implementation — every module takes
// its dependencies as arguments precisely so the tests can stay this small.

export function fakeStorage({ failOnWrite = false } = {}) {
  const map = new Map();
  return {
    get size() { return map.size; },
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => {
      if (failOnWrite) throw new Error("QuotaExceededError");
      map.set(key, String(value));
    },
    removeItem: (key) => map.delete(key),
    raw: map,
  };
}

export function fakeEventTarget() {
  const handlers = new Map();
  return {
    handlers,
    addEventListener(type, handler) {
      if (!handlers.has(type)) handlers.set(type, new Set());
      handlers.get(type).add(handler);
    },
    removeEventListener(type, handler) {
      handlers.get(type)?.delete(handler);
    },
    emit(type, event = {}) {
      for (const handler of [...(handlers.get(type) ?? [])]) handler(event);
    },
    listenerCount(type) {
      return handlers.get(type)?.size ?? 0;
    },
  };
}

export function keyEvent(code, extra = {}) {
  return { code, target: null, repeat: false, preventDefault() { this.defaultPrevented = true; }, defaultPrevented: false, ...extra };
}

export function fakeGamepad({ id = "Test Pad", buttons = [], axes = [] } = {}) {
  return {
    id,
    connected: true,
    buttons: buttons.map((value) => (typeof value === "boolean" ? { pressed: value, value: value ? 1 : 0 } : { pressed: false, value })),
    axes,
  };
}

/** A manual clock, so loop and history tests are not wall-clock dependent. */
export function fakeClock(start = 0) {
  let now = start;
  return {
    now: () => now,
    advance(ms) { now += ms; return now; },
    set(value) { now = value; },
  };
}
