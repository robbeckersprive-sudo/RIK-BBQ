import {randomUUID,randomBytes} from 'node:crypto'
import {openDatabase} from './postgres.mjs'

// Verifieer met de beperkte rol. De hele test wordt bewust teruggedraaid.
// Dit script gebruikt uitsluitend de drie proeftabellen en belt geen PSP.
export async function verifyStorage(host,password) {
  const db=openDatabase({host,password})
  const rollback=new Error('probe-complete')
  const id=randomUUID(), owner=randomBytes(32).toString('hex')
  const created=Date.now()
  try {
    try {
      await db.transaction(async tx=>{
        const row=await tx.insert({id,owner,request:randomUUID(),attempt:randomUUID(),created,quote:'{"total":3085}'})
        if(row.state!=='creating'||row.id!==id||row.created!==created) throw Error()
        await tx.record(id,'creating','start',created)
        await tx.record(id,'creating','start',created)
        await tx.update({...row,state:'canceled',verified:'poll'})
        if ((await tx.current(owner))?.state!=='canceled') throw Error()
        throw rollback
      })
    } catch (e) { if(e!==rollback)throw e }
    if(await db.transaction(tx=>tx.byId(id)))throw Error()
  } finally {await db.close()}
}
