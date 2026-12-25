# Reproduce scoped-target delta-cache test

Use a fresh isolated workspace. Copy these three scripts there, copy the application's `js/*.js` modules beside them and install the exact SDK dependency versions described in the existing [browser SDK QA instructions](../RTDB_BROWSER_SDK_QA_JA.md) with the existing dependency lock. Use a synthetic-principal Rules fixture named `synthetic-latest.rules.json` (owner DEMO_OWNER_ONLY, widget DEMO_WIDGET_ONLY). Never copy actual account identifiers, credentials, real records or production config into this workspace.

Change only the first three lines of the isolated `firebase.js` copy:

```js
import {initializeApp} from '@firebase/app';
const noAuth=()=>{throw Error('Real auth prohibited in offline SDK QA');};const getAuth=noAuth,GoogleAuthProvider=noAuth,signInWithPopup=noAuth,onAuthStateChanged=noAuth,signOut=noAuth,setPersistence=noAuth,browserLocalPersistence=null,inMemoryPersistence=null;
import {getDatabase,goOffline,goOnline,ref,query,orderByChild,startAt,onChildAdded,onChildChanged,onValue,get,runTransaction,serverTimestamp} from '@firebase/database';
```

Set NOVA_QA_CHROME to the approved Chrome headless shell executable and NOVA_QA_RTDB_JAR to the RTDB Emulator JAR. Execute with the loopback-only proxy configuration:

```sh
NO_PROXY=127.0.0.1,localhost no_proxy=127.0.0.1,localhost HTTPS_PROXY= HTTP_PROXY= ALL_PROXY= https_proxy= http_proxy= all_proxy= timeout 100 python3 run.py
```

The test harness starts its own loopback emulator (port 19022), synthetic admin fixture and synthetic Google identity in the emulator; actual Google authentication is disabled. The browser's network routing and CSP restrict access to the emulator and local QA server. It tests only the production Sync/Store and PASS transport module logic; it does not use the actual public app UI or actual Firebase data.

The scripts' only fixture data are synthetic. The sanitized Rules fixture is intentionally not included. The real UI two-tab test is a separate script in the parent QA directory.
