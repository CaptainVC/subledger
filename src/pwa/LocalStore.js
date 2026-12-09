const LocalStore = (() => {
  const databaseName = 'subledger-local';
  const storeName = 'ledger';
  const key = 'current';
  const backupIndex = 'weekly-backups';
  const driveKey = 'drive-connection';
  const deviceKey = 'drive-device';
  const backupKey = timestamp => 'weekly:' + timestamp;
  const week = 7 * 24 * 60 * 60 * 1000;
  const retention = 3;
  let connection;

  function open() {
    if (!connection) {
      connection = new Promise((resolve, reject) => {
        const request = indexedDB.open(databaseName, 1);
        request.onupgradeneeded = () => request.result.createObjectStore(storeName);
        request.onsuccess = () => {
          const database = request.result;
          database.onversionchange = () => {
            database.close();
            connection = undefined;
          };
          resolve(database);
        };
        request.onerror = () => reject(request.error);
        request.onblocked = () => reject(new Error('Close other SubLedger windows, then reopen the app.'));
      }).catch(error => {
        connection = undefined;
        throw error;
      });
    }
    return connection;
  }

  function readSnapshot(raw) {
    if (raw === undefined) {
      const data = Ledger.blank();
      data.settings.theme = 'system';
      return data;
    }
    return Ledger.migrate(JSON.parse(raw));
  }

  async function transaction(mode, keys, operation) {
    const database = await open();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(storeName, mode);
      const store = transaction.objectStore(storeName);
      const requests = keys.map(name => store.get(name));
      let result;
      let failure;
      let remaining = requests.length;
      const ready = () => {
        if (--remaining) return;
        try {
          result = operation(requests.map(request => request.result), store);
        } catch (error) {
          failure = error;
          transaction.abort();
        }
      };
      for (const request of requests) request.onsuccess = ready;
      transaction.oncomplete = () => resolve(result);
      transaction.onabort = () => {
        const error = failure || transaction.error;
        reject(error?.name === 'QuotaExceededError'
          ? new Error('Device storage is full. Export a backup and free space before saving.')
          : error || new Error('Could not access the ledger on this device.'));
      };
    });
  }

  const load = () => transaction('readonly', [key], ([raw]) => readSnapshot(raw));

  function save(command) {
    return transaction('readwrite', [key], ([raw], store) => {
      const current = readSnapshot(raw);
      if (current.revision !== command.revision) throw new Error('The ledger changed in another window. Reload before saving.');
      const result = Ledger.apply(current, command);
      store.put(JSON.stringify(result.data), key);
      return result;
    });
  }

  function captureWeeklyBackup() {
    return transaction('readwrite', [key, backupIndex], ([raw, timestamps = []], store) => {
      const now = Date.now();
      if (raw === undefined || (timestamps.length && now - timestamps[0] < week)) return timestamps;
      const next = [now, ...timestamps];
      const kept = next.slice(0, retention);
      store.put(raw, backupKey(now));
      store.put(kept, backupIndex);
      for (const old of next.slice(retention)) store.delete(backupKey(old));
      return kept;
    });
  }

  function readBackup(timestamp) {
    return transaction('readonly', [backupKey(timestamp)], ([raw]) => {
      if (raw === undefined) throw new Error('That backup is no longer available.');
      return raw;
    });
  }

  const loadDrive = () => transaction('readonly',[driveKey],([config]) => config);
  const driveDevice = () => transaction('readwrite',[deviceKey],([saved],store) => {
    if (saved) return saved;
    const id = crypto.randomUUID();
    store.put(id,deviceKey);
    return id;
  });
  const saveDrive = config => transaction('readwrite',[driveKey],(_,store) => {
    if (config) store.put(config,driveKey);
    else store.delete(driveKey);
  });

  return { load, save, captureWeeklyBackup, readBackup, loadDrive, saveDrive, driveDevice };
})();
