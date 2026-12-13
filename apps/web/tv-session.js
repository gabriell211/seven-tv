(function () {
  'use strict';
  function base64(buffer) {
    return btoa(String.fromCharCode.apply(null, new Uint8Array(buffer)));
  }
  function database(action, record) {
    return new Promise(function (resolve, reject) {
      var done = false,
        db;
      var timer = setTimeout(function () {
        finish(new Error('storage'));
      }, 2500);
      function finish(error, value) {
        clearTimeout(timer);
        if (db) db.close();
        if (done) return;
        done = true;
        if (error) reject(error);
        else resolve(value);
      }
      var request = indexedDB.open('seven-tv-device', 1);
      request.onupgradeneeded = function () {
        request.result.createObjectStore('sessions');
      };
      request.onerror = request.onblocked = function () {
        finish(new Error('storage'));
      };
      request.onsuccess = function () {
        db = request.result;
        if (done) return db.close();
        try {
          var tx = db.transaction('sessions', action === 'get' ? 'readonly' : 'readwrite');
          var store = tx.objectStore('sessions');
          var op = action === 'put' ? store.put(record, 'provider') : store[action]('provider');
          tx.oncomplete = function () {
            finish(null, op.result);
          };
          tx.onabort = function () {
            finish(new Error('storage'));
          };
        } catch (error) {
          finish(error);
        }
      };
    });
  }
  function ignore() {
    return null;
  }
  function prepare() {
    return Promise.resolve()
      .then(function () {
        if (!window.indexedDB || !window.crypto || !crypto.subtle || !window.TextEncoder) return null;
        return crypto.subtle
          .generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify'])
          .then(function (pair) {
            return crypto.subtle.exportKey('spki', pair.publicKey).then(function (encoded) {
              return { publicKey: base64(encoded), privateKey: pair.privateKey };
            });
          });
      })
      .catch(ignore);
  }
  function clear() {
    return database('delete').catch(ignore);
  }
  function save(device, ticket) {
    if (!device || !ticket) return clear();
    return database('put', { key: device.privateKey, ticket: ticket }).catch(clear);
  }
  function resume(post) {
    return database('get')
      .catch(ignore)
      .then(function (record) {
        if (
          !record ||
          !record.key ||
          !record.ticket ||
          !window.crypto ||
          !crypto.subtle ||
          !window.TextEncoder ||
          typeof crypto.subtle.sign !== 'function'
        )
          return false;
        return post('/api/provider/challenge', {})
          .then(function (response) {
            if (!response.ok) throw new Error('challenge');
            return response.json();
          })
          .then(function (data) {
            if (!/^[a-f0-9]{64}$/.test(data.challenge)) throw new Error('challenge');
            var message = 'seven-tv:provider-device:v1:' + data.challenge + ':' + record.ticket;
            return Promise.resolve()
              .then(function () {
                return crypto.subtle.sign(
                  { name: 'ECDSA', hash: 'SHA-256' },
                  record.key,
                  new TextEncoder().encode(message)
                );
              })
              .then(
                function (signature) {
                  return post('/api/provider/resume', {
                    ticket: record.ticket,
                    challenge: data.challenge,
                    signature: base64(signature),
                  });
                },
                function () {
                  return { status: 401 };
                }
              );
          })
          .then(function (response) {
            if (response.status === 401)
              return clear().then(function () {
                return false;
              });
            if (!response.ok) throw new Error('resume');
            return true;
          });
      });
  }
  window.SevenTVSession = { prepare: prepare, save: save, clear: clear, resume: resume };
})();
