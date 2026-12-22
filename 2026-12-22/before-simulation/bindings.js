const aliases = new Map(JSON.parse(localStorage.getItem('tagNames') || '[]'))
let lastRows = []
function populate(rows){
 lastRows=rows
 const select=el('tag')
 const previous=select.value
 const active=new Set(rows.map(r=>r.id))
 const ids=[...new Set([...active,...aliases.keys()])]
 select.replaceChildren(...ids.map(id=>new Option((aliases.get(id)||'Без имени')+' · '+id+(active.has(id)?'':' · офлайн'),id)))
 if(ids.includes(previous))select.value=previous
 if(select.value!==previous)el('nickname').value=aliases.get(select.value)||''
 el('bind').disabled=!select.value
 el('unbind').disabled=!aliases.has(select.value)
}
el('tag').onchange=()=>{
 el('nickname').value=aliases.get(el('tag').value)||''
 el('unbind').disabled=!aliases.has(el('tag').value)
}
function saveName(name){
 const id=el('tag').value
 if(!id)return
 if(name)aliases.set(id,name)
 else aliases.delete(id)
 localStorage.setItem('tagNames',JSON.stringify([...aliases]))
 el('nickname').value=name
 draw(lastRows)
}
el('binding').onsubmit=e=>{
 e.preventDefault()
 const name=el('nickname').value.trim()
 if(name)saveName(name)
}
el('unbind').onclick=()=>saveName('')
