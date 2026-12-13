'use strict';

// A single application process holds the preview for the duration of an import.
// The permanent generation pointer changes only when the entire feed succeeds.
function createFirstLibrary() {
  const pending = new Map();
  return {
    forSession(account, version) {
      if (!account || account.generation || account.state !== 'loading') return account;
      const preview = pending.get(account.id);
      if (!preview || preview.version !== version) return account;
      return { ...account, generation: preview.generation, total: preview.total, preview: true };
    },
    begin(accountId, generation, version) {
      const kinds = new Set();
      let lastTotal = 0;
      return {
        shouldPublish(batch, total) {
          const prior = kinds.size;
          for (const row of batch) kinds.add(row.kind);
          return total > lastTotal && (kinds.size !== prior || total - lastTotal >= 25000);
        },
        publish(total) {
          lastTotal = total;
          pending.set(accountId, { generation, total, version });
        },
        close() {
          if (pending.get(accountId)?.generation === generation) pending.delete(accountId);
        },
      };
    },
  };
}
module.exports = { createFirstLibrary };
