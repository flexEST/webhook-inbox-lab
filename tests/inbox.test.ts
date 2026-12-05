import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseScenario, simulate } from '../inbox.ts';
import type { Delivery, State } from '../inbox.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const e = (version:number, kind:Delivery['kind'], id = `evt-${version}`, order='cart'):Delivery =>
  ({order,version,id,kind});
const run = (deliveries:Delivery[], state:State, shipments=0, pending:number[]=[]) =>
  simulate(parseScenario({deliveries,expect:{cart:{state,shipments,pending}}}));

test('events drain in version order, exactly one shipment',()=>{
  const r=run([e(3,'ship_requested'),e(3,'ship_requested'),e(2,'paid'),e(1,'created')],'shipped',1);
  assert.deepEqual(r.failures,[]);
  assert.deepEqual(r.outcomes.map(o=>o.status), ['buffered','duplicate','buffered','applied','applied','applied']);
});
test('same version and kind is duplicate even with another event id',()=>{
  const r=run([e(1,'created'),e(1,'created','alternate')],'created');
  assert.equal(r.outcomes.at(-1)?.status,'duplicate');
});
test('ID collisions and competing versions are reported without applying them',()=>{
  const r=run([e(1,'created'),e(2,'paid'),e(3,'cancelled','evt-2'),
    e(2,'cancelled','conflicting'),e(3,'ship_requested')],'shipped',1);
  assert.deepEqual(r.failures,[]);
  assert.deepEqual(r.outcomes.filter(o=>o.status==='conflict').map(o=>o.version),[3,2]);
});
test('missing version never silently applies later event',()=>{
  const r=run([e(1,'created'),e(3,'ship_requested')],'created',0,[3]);
  assert.deepEqual(r.failures,[]);
});
test('cancellation before shipment never dispatches',()=>{
  const r=run([e(1,'created'),e(2,'paid'),e(4,'ship_requested'),e(3,'cancelled')],'cancelled');
  assert.deepEqual(r.failures,[]);
  assert.equal(r.outcomes.at(-1)?.status,'invalid-transition');
});
test('ship requests after successful shipping are rejected',()=>{
  const r=run([e(1,'created'),e(2,'paid'),e(3,'ship_requested'),e(4,'ship_requested')],'shipped',1);
  assert.deepEqual(r.failures,[]);
  assert.equal(r.outcomes.at(-1)?.status,'invalid-transition');
});
test('no order with a delivery slips past the regression assertions',()=>{
  assert.deepEqual(run([e(1,'created','other','other')],'new').failures,['other: missing expectation']);
});
test('rejects fractional versions, unknown actions and malformed expectations',()=>{
  for (const bad of [e(1.5,'created'),{...e(1,'created'),kind:'oops'}])
    assert.throws(()=>parseScenario({deliveries:[bad],expect:{cart:{}}}),/Invalid delivery/);
  assert.throws(()=>parseScenario({deliveries:[],expect:{cart:{state:'new',shipments:0,pending:[1,1]}}}),/Invalid order/);
});
test('CLI proves safe inbox pass and naive handler fail end-to-end',()=>{
  const invoke = (flags:string[]) => spawnSync(process.execPath,
    ['cli.ts',...flags,'fixtures/delivery-storm.json'],{cwd:root,encoding:'utf8'});
  const pass = invoke(['--json']);
  assert.equal(pass.status,0,pass.stderr);
  assert.equal(JSON.parse(pass.stdout).actual['demo-A'].shipments,1);
  const fail = invoke(['--naive']);
  assert.equal(fail.status,1,fail.stderr);
  assert.match(fail.stderr,/shipments: expected 1; got 4/);
});
