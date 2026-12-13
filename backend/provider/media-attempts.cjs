'use strict';
const { ProviderError } = require('./network.cjs');

// A video element cannot read an HTTP error body. Remember only the source
// outcome for this browser attempt so a refusal never starts another stream.
function createMediaAttempts(clock = Date.now) {
  const active = new Map();
  function key(account, item, attempt) {
    if (!account.sessionId || !/^[a-f0-9]{24}$/.test(attempt || '')) return null;
    return account.sessionId + ':' + item.id + ':' + attempt;
  }
  return {
    begin(account, item, attempt) {
      const id = key(account, item, attempt);
      if (!id) return null;
      active.delete(id);
      if (active.size >= 1024) active.delete(active.keys().next().value);
      const state = {};
      active.set(id, state);
      return (error) => {
        if (active.get(id) !== state) return;
        if (!error) return active.delete(id);
        state.code = error.code;
        state.status = error.status;
        state.expires = clock() + 60000;
      };
    },
    check(account, item, attempt) {
      const id = key(account, item, attempt);
      const state = active.get(id);
      if (!state || !state.expires) return;
      if (clock() >= state.expires) return active.delete(id);
      throw new ProviderError(state.code, state.status);
    },
  };
}
module.exports = { createMediaAttempts };
