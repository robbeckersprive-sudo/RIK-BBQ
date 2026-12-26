const { address, delivery }=require('../src/lib/delivery.ts')
const assert=require('node:assert/strict')
const row={guest:' M.   van  Oorschot ',email:'test@example.invalid',postcode:'1012ab',houseNumber:'12',street:'Teststraat',town:'Amsterdam',day:'2028-02-29'}
assert.deepEqual(address(row),{...row,guest:'M. van Oorschot',addition:'',postcode:'1012 AB'})
for(const [key,val] of [['town','<script>'],['street','A\nB'],['guest','\u200B'],['email','test@invalid'],['email','bad@@example.nl'],['houseNumber',1234],['houseNumber','01'],['postcode','1012AB\t'],['day','2026-02-29'],['addition','!'.repeat(11)],['addition',null],['street','t'.repeat(91)],['guest','q'.repeat(71)]])assert.throws(()=>address({...row,[key]:val}),Error)
assert.throws(()=>address([]),Error)
Object.assign(process.env,{ROOK_DAYS:'3,5,6',ROOK_POSTCODES:'1000-3999,5000-6999',ROOK_SHIPPING_CENTS:'695',ROOK_CUTOFF_HOUR:'14',ROOK_LEAD_DAYS:'2',ROOK_DAY_CAPACITY:'50'})
const monday='2026-12-21T12:59:59Z'
const plan=(instant=monday,usage={},code='1012 ab')=>delivery(code,usage,new Date(instant))
const dates=({days})=>days.map(d=>d.date)
assert.equal(plan().shipping,695)
assert.equal(plan().days[0].label,'woensdag 23 december')
assert.deepEqual(dates(plan()),['2026-12-23','2026-12-25','2026-12-26','2026-12-30'])
assert.deepEqual(dates(plan('2026-12-21T13:00:00Z')),['2026-12-25','2026-12-26','2026-12-30','2027-01-01'])
assert.equal(dates(plan(monday,{'2026-12-23':50}))[0],'2026-12-25')
assert.equal(dates(plan(monday,{'2026-12-23':49}))[0],'2026-12-23')
assert.throws(()=>plan(monday,{},'9999 zz'),/postcode/)
assert.throws(()=>plan(monday,{},'4010 AB'),/postcode/)
process.env.ROOK_DAYS='1,2,3,4,5,6,7'
assert.equal(dates(plan('2026-03-27T13:00:00Z'))[0],'2026-03-30')
assert.equal(dates(plan('2026-03-29T11:59:00Z'))[0],'2026-03-31')
assert.equal(dates(plan('2026-03-29T12:00:00Z'))[0],'2026-04-01')
assert.equal(dates(plan('2026-10-25T13:00:00Z'))[0],'2026-10-28')
assert.equal(dates(plan('2026-03-29T22:00:00Z'))[0],'2026-04-01')
process.env.ROOK_DAY_CAPACITY='0'
assert.throws(()=>plan(),/vol/)
process.env.ROOK_SHIPPING_CENTS='-10'
assert.throws(()=>plan(),Error)
console.log('Address, delivery, ranges, capacity, cutoff, DST, shipping OK')
