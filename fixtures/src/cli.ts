import { runScenario } from './run.ts'

const [name,...extra] = process.argv.slice(2)
if (!name || extra.length) throw new Error('usage: npm run fixture:verify -- <scenario>')
console.log(JSON.stringify(await runScenario(name),null,2))
