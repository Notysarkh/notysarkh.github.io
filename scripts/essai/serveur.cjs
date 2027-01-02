const B='http://localhost:8096',fs=require('fs')
const H='MediaBrowser Client="T", Device="T", DeviceId="t", Version="1"'
let tok=''
const c=async(m,p,b)=>{const r=await fetch(B+p,{method:m,headers:{'Content-Type':'application/json',Authorization:H+(tok?`, Token="${tok}"`:'')},body:b?JSON.stringify(b):undefined});const t=await r.text();if(!r.ok)console.log(m,p,r.status,t.slice(0,150));try{return JSON.parse(t)}catch{return t}}
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
;(async()=>{
 for(let i=0;i<40;i++){try{const r=await fetch(B+'/System/Info/Public');if(r.ok&&(await fetch(B+'/Startup/User')).ok)break}catch{}await sleep(1000)}
 await c('POST','/Startup/Configuration',{UICulture:'fr',MetadataCountryCode:'FR',PreferredMetadataLanguage:'fr'})
 await c('GET','/Startup/User');await c('POST','/Startup/User',{Name:'test',Password:'local-test-placeholder'})
 await c('POST','/Startup/RemoteAccess',{EnableRemoteAccess:true,EnableAutomaticPortMapping:false});await c('POST','/Startup/Complete')
 const a=await c('POST','/Users/AuthenticateByName',{Username:'test',Pw:'local-test-placeholder'});tok=a.AccessToken;const u=a.User.Id
 const opt=p=>({LibraryOptions:{PathInfos:[{Path:p}],EnableRealtimeMonitor:false}})
 for(const [n,t,p] of [['Films','movies','/media/films'],['BD','books','/media/bd'],['Livres','books','/media/livres']])await c('POST',`/Library/VirtualFolders?name=${n}&collectionType=${t}&refreshLibrary=false`,opt(p))
 await c('POST','/Library/Refresh')
 let items=[];for(let i=0;i<25;i++){await sleep(2000);const r=await c('GET',`/Items?userId=${u}&recursive=true&includeItemTypes=Book,Movie&fields=ProviderIds,OriginalTitle,Path,Overview,People,Genres`);if(r.Items?.length&&r.Items.length===items.length&&i>6)break;items=r.Items||[]}
 fs.writeFileSync('/tmp/jfs/acc.json',JSON.stringify({tok,u}))
 for(const i of items)console.log(JSON.stringify({T:i.Type,N:i.Name,S:i.SeriesName,I:i.IndexNumber,P:i.ParentIndexNumber,Y:i.ProductionYear,Path:i.Path,Pr:i.ProviderIds,O:i.Overview,Pe:i.People?.map(p=>p.Name+':'+p.Type),G:i.Genres,Im:i.ImageTags,K:i.T}))
 console.log(Object.keys(items[0]).join())
})()
