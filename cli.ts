import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { parseScenario, simulate } from './inbox.ts';

try {
  const { values, positionals } = parseArgs({
    options:{ naive:{type:'boolean'}, json:{type:'boolean'}, help:{type:'boolean',short:'h'} },
    allowPositionals:true
  });
  if (values.help) {
    console.log('Usage: node cli.ts [--naive] [--json] SCENARIO.json');
  } else {
    if (positionals.length !== 1) throw new Error('Give exactly one scenario file (see --help)');
    const scenario = parseScenario(JSON.parse(readFileSync(positionals[0], 'utf8')));
    const result = simulate(scenario, values.naive ? 'naive' : 'inbox');
    if (values.json) console.log(JSON.stringify(result,null,2));
    else {
      for (const event of result.outcomes)
        console.log(`${event.status.padEnd(18)} ${event.order} v${event.version} ${event.id}`);
      for (const [order, value] of Object.entries(result.actual))
        console.log(`${order}: ${value.state}; shipments=${value.shipments}; pending=[${value.pending.join(', ')}]`);
      for (const failure of result.failures) console.error(`FAIL: ${failure}`);
      if (!result.failures.length) console.log('All assertions passed');
    }
    process.exitCode = result.failures.length ? 1 : 0;
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Invalid input');
  process.exitCode = 2;
}
