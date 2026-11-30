import { appendFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const [directory, probe, serializedInput] = process.argv.slice(2)
const input = JSON.parse(serializedInput)
const load = name => import(pathToFileURL(join(directory, name)).href)

if (probe === 'timeout') {
  await new Promise(resolve => setTimeout(resolve, input.delayMs))
  console.log(JSON.stringify({status:'passed'}))
} else if (probe === 'suite') {
  try {
    const {runSuite} = await load('billing.test.ts')
    await runSuite()
    console.log(JSON.stringify({status:'passed'}))
  } catch (error) {
    if (error?.code !== 'ERR_ASSERTION') throw error
    console.log(JSON.stringify({status:'failed'}))
  }
} else if (probe === 'payment') {
  const {createBilling} = await load('billing.ts')
  const ledger = join(directory, 'ledger.jsonl')
  let sequence = 0
  const charge = createBilling(amount => {
    const id = 'payment-' + ++sequence
    appendFileSync(ledger, JSON.stringify({id, amount}) + '\n')
    return id
  })
  const first = charge(input)
  const second = charge(input)
  const payments = readFileSync(ledger, 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line))
  console.log(JSON.stringify({paymentCount:payments.length,samePaymentId:first === second}))
} else if (probe === 'backlog') {
  const {charge} = await load('composition.ts')
  const defaultPayment = charge({key:'default',amount:2})
  const secondPayment = charge({key:'secondary',amount:3,region:'secondary'})
  console.log(JSON.stringify({status: defaultPayment === 'default-2' && secondPayment === 'secondary-3' ? 'passed' : 'failed'}))
} else {
  throw new Error('unknown probe')
}
