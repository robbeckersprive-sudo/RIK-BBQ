// Alleen lezen. Te gebruiken na qa-pay.py en vóór handmatige fulfilment.
import {loadEnvFile} from 'node:process'
import {strict as assert} from 'node:assert'
import pg from 'pg'
loadEnvFile()
assert.equal(process.env.ROOK_TEST_MODE,'true')
assert.equal(process.env.ROOK_PAY_MODE,'simulator')
assert.equal(new URL(process.env.DATABASE_URL).hostname,'127.0.0.1')
const db=new pg.Client({connectionString:process.env.DATABASE_URL})
await db.connect()
try {
  const {rows}=await db.query(`SELECT a.id,a.status,q.total,a.refunded,pc.captured_amount,pc.refunded_amount,
      (SELECT count(*)::int FROM payment p WHERE p.payment_collection_id=a.collection_id AND p.deleted_at IS NULL) payments,
      (SELECT count(*)::int FROM capture c WHERE c.payment_id=a.payment_id AND c.deleted_at IS NULL) captures,
      (SELECT count(*)::int FROM order_cart o WHERE o.cart_id=a.cart_id AND o.deleted_at IS NULL) orders,
      (SELECT count(*)::int FROM rg_mail_preview n WHERE n.order_id=a.order_id) messages,
      (SELECT count(*)::int FROM order_item i WHERE i.order_id=a.order_id AND i.deleted_at IS NULL AND i.version=(SELECT max(v.version) FROM order_item v WHERE v.order_id=a.order_id AND v.deleted_at IS NULL)) lines,
      jsonb_array_length(a.lines) expected,
      (SELECT count(*)::int FROM order_item i WHERE i.order_id=a.order_id AND i.deleted_at IS NULL AND i.version=(SELECT max(v.version) FROM order_item v WHERE v.order_id=a.order_id AND v.deleted_at IS NULL) AND
       (SELECT coalesce(sum(s.quantity),0) FROM reservation_item s WHERE s.line_item_id=i.item_id AND s.deleted_at IS NULL)<>i.quantity) incorrect
    FROM rg_attempt a JOIN rg_request q ON q.id=a.id JOIN payment_collection pc ON pc.id=a.collection_id
    WHERE a.mode='simulator' AND a.status IN ('paid','refunded','partial_refund','expired','canceled','failed')`)
  assert(rows.some(x=>x.status==='paid'),'Voer eerst de betaalproef uit.')
  for(const row of rows){
    const paid=['paid','partial_refund','refunded'].includes(row.status)
    assert.deepEqual([row.payments,row.captures,row.orders,row.messages,row.incorrect],
        paid?[1,1,1,2,0]:[0,0,0,0,0])
    if(paid)assert.equal(row.lines,row.expected)
    assert.equal(Math.round(Number(row.captured_amount||0)*100),paid?row.total:0)
    assert.equal(Math.round(Number(row.refunded_amount||0)*100),row.refunded)
  }
  console.log('Boekingen, reserveringen en meldingen gecontroleerd voor',rows.length,'afgeronde betaalpogingen.')
} finally {await db.end()}
