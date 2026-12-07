import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';

const source = await readFile(new URL('./public/app.js', import.meta.url), 'utf8');
const day = '2026-12-07';
const rider = {id:'r1', role:'rider', name:'Rider A'};
const dashboard = {
  user:rider, day, tomorrow:'2026-12-08', config:{lockout:'07:00'},
  stops:[], nextStops:[], load:[], reasons:[], locked:false
};

function browser(storage, online, sends, { loseResponse = false } = {}) {
  const elements = new Map();
  const navigator = {onLine:online};
  const listeners = new Map();
  const ctx = {
    document:{
      getElementById(id) {
        if (!elements.has(id)) elements.set(id, {innerHTML:''});
        return elements.get(id);
      },
      body:{classList:{toggle(){}}},
      addEventListener(){},
      querySelector(){return null;}
    },
    window:{addEventListener(name, callback){listeners.set(name,callback);}},
    navigator, setInterval(){}, console, crypto, Intl, AbortSignal,
    localStorage:{
      getItem:key=>storage.get(key) ?? null,
      setItem:(key,value)=>storage.set(key,value)
    },
    async fetch(path, options) {
      if (path === '/api/view') return Response.json(dashboard);
      assert.equal(path, '/api/complete');
      sends.push(JSON.parse(options.body));
      if (loseResponse) throw new TypeError('Connection dropped');
      return Response.json({stop:{status:'not delivered'}});
    }
  };
  runInNewContext(source.replace(/\nif\(session\)\{await refresh\(\);await sync\(\);\}\s*$/, '') + `
    session = {user: ${JSON.stringify(rider)}, token:'fixture'};
    view = ${JSON.stringify(dashboard)};
    globalThis.queueAction = enqueue;
  `,ctx);
  return {queueAction:ctx.queueAction, reconnect:()=>{navigator.onLine=true;return listeners.get('online')();}};
}

test('offline action survives reload and retransmits the same ID after a lost response', async () => {
  const storage = new Map();
  const sends = [];
  const offline = browser(storage,false,sends);
  await offline.queueAction('c1','not delivered','gate locked');
  await offline.queueAction('c1','not delivered','gate locked');
  assert.equal(sends.length,0);
  const [action] = JSON.parse(storage.get('mm.queue.r1'));
  assert.ok(action.action);
  assert.equal(JSON.parse(storage.get('mm.queue.r1')).length,1);

  const unstable = browser(storage,false,sends,{loseResponse:true});
  await unstable.reconnect();
  assert.equal(JSON.parse(storage.get('mm.queue.r1')).length,1);
  const stable = browser(storage,false,sends);
  await stable.reconnect();
  assert.deepEqual(sends,[action,action]);
  assert.deepEqual(JSON.parse(storage.get('mm.queue.r1')),[]);
});