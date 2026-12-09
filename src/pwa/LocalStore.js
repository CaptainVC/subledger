const LocalStore = (() => {
  const databaseName = 'subledger-local';
  const storeName = 'ledger';
  const key = 'current';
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

  async function transaction(mode, operation) {
    const database = await open();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(storeName, mode);
      const store = transaction.objectStore(storeName);
      const request = store.get(key);
      let result;
      let failure;
      request.onsuccess = () => {
        try {
          result = operation(readSnapshot(request.result), store);
        } catch (error) {
          failure = error;
          transaction.abort();
        }
      };
      transaction.oncomplete = () => resolve(result);
      transaction.onabort = () => {
        const error = failure || transaction.error;
        reject(error?.name === 'QuotaExceededError'
          ? new Error('Device storage is full. Export a backup and free space before saving.')
          : error || new Error('Could not access the ledger on this device.'));
      };
    });
  }

  const load = () => transaction('readonly', data => data);

  function save(command) {
    return transaction('readwrite', (current, store) => {
      if (current.revision !== command.revision) throw new Error('The ledger changed in another window. Reload before saving.');
      const result = Ledger.apply(current, command);
      store.put(JSON.stringify(result.data), key);
      return result;
    });
  }

  return { load, save };
})();
