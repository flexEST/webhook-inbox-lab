export type Kind = 'created' | 'paid' | 'ship_requested' | 'cancelled';
export type State = 'new' | 'created' | 'paid' | 'shipped' | 'cancelled';
export type Delivery = Readonly<{ id:string; order:string; version:number; kind:Kind }>;
export type Expectation = { state:State; shipments:number; pending:number[] };
export type Outcome = {
  order:string; id:string; version:number;
  status:'buffered'|'applied'|'duplicate'|'conflict'|'invalid-transition';
};
export type Scenario = { deliveries:Delivery[]; expect:Record<string,Expectation> };
type Order = { state:State; next:number; shipments:number; pending:Map<number,Delivery>; versions:Map<number,Delivery> };
const eventKinds = ['created','paid','ship_requested','cancelled'] as const;
const states = ['new','created','paid','shipped','cancelled'] as const;
const identifier = /^[A-Za-z][A-Za-z0-9_-]{0,79}$/;

function record(value:unknown): value is Record<string,unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function validVersion(value:unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1;
}

export function parseScenario(value:unknown): Scenario {
  if (!record(value) || !Array.isArray(value.deliveries) || !record(value.expect)
      || value.deliveries.length > 10_000) throw new Error('Expected deliveries array (max 10,000) and expect object');
  const deliveries:Delivery[] = value.deliveries.map((item:unknown, index) => {
    if (!record(item) || typeof item.id !== 'string' || !identifier.test(item.id) ||
        typeof item.order !== 'string' || !identifier.test(item.order) || !validVersion(item.version) ||
        typeof item.kind !== 'string' || !eventKinds.includes(item.kind as Kind))
      throw new Error(`Invalid delivery at index ${index}`);
    return { id:item.id, order:item.order, version:item.version, kind:item.kind as Kind };
  });
  const expect:Record<string,Expectation> = Object.create(null);
  for (const [order, item] of Object.entries(value.expect)) {
    if (!identifier.test(order) || !record(item) || typeof item.state !== 'string' ||
        !states.includes(item.state as State) || typeof item.shipments !== 'number' ||
        !Number.isSafeInteger(item.shipments) || item.shipments < 0 || !Array.isArray(item.pending) ||
        !item.pending.every(validVersion) || new Set(item.pending).size !== item.pending.length)
      throw new Error('Invalid order assertion');
    expect[order] = { state:item.state as State, shipments:item.shipments, pending:[...item.pending].sort((a,b)=>a-b) };
  }
  if (!Object.keys(expect).length) throw new Error('Include at least one order assertion');
  return { deliveries, expect };
}

function fingerprint(event:Delivery) {
  return JSON.stringify([event.order,event.version,event.kind]);
}

export function simulate(scenario:Scenario, mode:'inbox'|'naive'='inbox') {
  const outcomes:Outcome[] = [];
  const orders = new Map<string,Order>();
  const ids = new Map<string,string>();
  function note(e:Delivery, status:Outcome['status']) {
    outcomes.push({order:e.order,id:e.id,version:e.version,status});
  }
  function apply(order:Order, event:Delivery) {
    const { state } = order;
    switch (event.kind) {
      case 'created': if (state === 'new') { order.state = 'created'; break; } return false;
      case 'paid': if (state === 'created') { order.state = 'paid'; break; } return false;
      case 'ship_requested':
        if (state === 'paid') { order.state = 'shipped'; order.shipments++; break; } return false;
      case 'cancelled':
        if (state === 'created' || state === 'paid') { order.state = 'cancelled'; break; } return false;
    }
    return true;
  }
  for (const event of scenario.deliveries) {
    let order = orders.get(event.order);
    if (!order) {
      order = { state:'new', next:1, shipments:0, pending:new Map(), versions:new Map() };
      orders.set(event.order,order);
    }
    if (mode === 'naive') {
      // Deliberately flawed example: dispatching every observed ship request.
      if (event.kind === 'ship_requested') {
        order.state = 'shipped';
        order.shipments++;
        note(event,'applied');
      } else note(event,apply(order,event)?'applied':'invalid-transition');
      continue;
    }
    const key = fingerprint(event);
    const known = ids.get(event.id);
    if (known !== undefined) { note(event,known === key ? 'duplicate' : 'conflict'); continue; }
    ids.set(event.id,key);
    const prior = order.versions.get(event.version);
    if (prior) { note(event,prior.kind === event.kind ? 'duplicate' : 'conflict'); continue; }
    order.versions.set(event.version,event);
    order.pending.set(event.version,event);
    if (event.version > order.next) note(event,'buffered');
    while (order.pending.has(order.next)) {
      const next = order.pending.get(order.next)!;
      order.pending.delete(order.next++);
      note(next,apply(order,next)?'applied':'invalid-transition');
    }
  }
  const actual:Record<string,Expectation> = Object.create(null);
  const failures:string[] = [];
  for (const [name,order] of orders) {
    actual[name] = {state:order.state,shipments:order.shipments,pending:[...order.pending.keys()].sort((a,b)=>a-b)};
    if (!Object.hasOwn(scenario.expect,name)) failures.push(`${name}: missing expectation`);
  }
  for (const [name,wanted] of Object.entries(scenario.expect)) {
    const got = actual[name] ?? {state:'new', shipments:0, pending:[]};
    for (const key of ['state','shipments','pending'] as const) {
      if (JSON.stringify(got[key]) !== JSON.stringify(wanted[key]))
        failures.push(`${name}.${key}: expected ${JSON.stringify(wanted[key])}; got ${JSON.stringify(got[key])}`);
    }
  }
  return { outcomes, actual, failures };
}
