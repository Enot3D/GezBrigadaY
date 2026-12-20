const firebaseConfig = {apiKey:'AIzaSyD8c4BOZcK8Ggn1APNRIeuoTSrQnAUxA9g',authDomain:'gaz-brigada.firebaseapp.com',projectId:'gaz-brigada',storageBucket:'gaz-brigada.firebasestorage.app',messagingSenderId:'708148971770',appId:'1:708148971770:web:8b11e06779cabb4038a143',measurementId:'G-QVFCL8P1P9'};
firebase.initializeApp(firebaseConfig);
const cloudAuth = firebase.auth();
const cloudDb = firebase.firestore();
const persistenceReady=cloudDb.enablePersistence({synchronizeTabs:true}).catch(()=>{});
const cloudDataRef = cloudDb.collection('appData').doc('production');
const cloudUsersRef = cloudDb.collection('users');
const adminEmail = 'egor.novoselisev@gmail.com';
const adminApp = firebase.initializeApp(firebaseConfig, 'admin-user-creator');
const adminAuth = adminApp.auth();
let cloudReady = false;
let cloudUser = null;
const blankCoordinates = [{point:'',system:'G54',x:'',y:'',z:'',b:''},{point:'',system:'G54',x:'',y:'',z:'',b:''}];
const defaultToolTypes = ['Фреза', 'Сверло', 'Метчик', 'Фасочник', 'Развёртка', 'Другой инструмент'];
const defaultData = { machines: [], parts: [], defectRecords: [], toolTypes: defaultToolTypes };
const dataVersion = 'v4-clean';
let data;
try {
  if(localStorage.getItem('brigada-data-version') === dataVersion) data=JSON.parse(localStorage.getItem('brigada-data') || 'null') || JSON.parse(JSON.stringify(defaultData));
  else { localStorage.removeItem('brigada-data'); localStorage.removeItem('brigada-data-version'); data=JSON.parse(JSON.stringify(defaultData)); }
} catch { localStorage.removeItem('brigada-data'); localStorage.removeItem('brigada-data-version'); data=JSON.parse(JSON.stringify(defaultData)); }
data.defectRecords = Array.isArray(data.defectRecords) ? data.defectRecords : [];
data.users = data.users && typeof data.users === 'object' ? data.users : {};
data.toolTypes = Array.isArray(data.toolTypes) && data.toolTypes.length ? [...new Set(data.toolTypes.filter(Boolean).map(String))] : [...defaultToolTypes];
let role = localStorage.getItem('brigada-role') || 'operator';
const $ = id => document.getElementById(id);
const machineById = id => data.machines.find(machine => machine.id === id);
let toolTypes = data.toolTypes;
function machineNumberValue(value){ const digits=String(value || '').replace(/\D/g,''); return digits ? Number(digits) : Number.MAX_SAFE_INTEGER; }
function formatMachineNumber(value){ const number=machineNumberValue(value); return Number.isFinite(number) && number !== Number.MAX_SAFE_INTEGER ? `№ ${String(number).padStart(2,'0')}` : String(value || '').trim(); }
function sortedMachines(){ return [...data.machines].sort((first,second)=>machineNumberValue(first.number)-machineNumberValue(second.number)); }
function machinesForPart(part){ if(!part.machineId && !Object.keys(part.machineConfigs||{}).length && (part.tools?.length||part.tool))return [{id:'unassigned',number:'—',name:'Станок не указан'}]; const excluded=new Set(part.excludedMachineIds || []); return sortedMachines().filter(machine=>{ if(excluded.has(machine.id))return false; const config=part.machineConfigs?.[machine.id]; return Boolean(config?.program?.trim()) || (machine.id===part.machineId && Boolean(part.program?.trim())); }); }
function configFor(part,machineId){ if(machineId==='unassigned')return {program:part.program||'',tools:part.tools||[],tool:part.tool||'',cell:part.cell||'',table1Fixture:part.table1Fixture||'',table2Fixture:part.table2Fixture||'',zero:part.zero||'',coordinates:part.coordinates||blankCoordinates}; const existing=part.machineConfigs?.[machineId]; if(existing)return existing; const source=part.machineConfigs?.[part.machineId] || {program:part.program,tools:part.tools,tool:part.tool,cell:part.cell}; if(machineId===part.machineId)return {...source,table1Fixture:part.table1Fixture,table2Fixture:part.table2Fixture,zero:part.zero,coordinates:part.coordinates}; return {program:machineById(machineId)?.program || '',tools:(source.tools || toolList(source)).map(tool=>({...tool})),tool:source.tool || '',cell:source.cell || '',table1Fixture:'',table2Fixture:'',zero:'G54 · X0.000 Y0.000 Z0.000',coordinates:blankCoordinates.map(coordinate=>({...coordinate}))}; }
function saveMachineConfig(part,machineId,config){ part.machineConfigs={...(part.machineConfigs || {}),[machineId]:config}; }
// Photos belong to a tool within a part, not to its machine magazine position.
function toolPhotoIdentity(tool){return [String(tool.type||'').trim().toLowerCase(),String(tool.detail||'').trim().toLowerCase().replace(/,/g,'.').replace(/\s+/g,' ')].join('|');}
function sharedToolPhoto(part,tool){
 const identity=toolPhotoIdentity(tool);
 const sources=[part.tools,...Object.values(part.machineConfigs||{}).map(config=>config.tools)];
 for(const source of sources){
  if(!Array.isArray(source))continue;
  const match=source.find(candidate=>candidate.photoId&&toolPhotoIdentity(candidate)===identity);
  if(match)return match.photoId;
 }
 return null;
}
function activePart(part,machineId){
 const config=configFor(part,machineId);
 return {...part,...config,tools:toolList(config).map(tool=>({...tool,photoId:sharedToolPhoto(part,tool)||tool.photoId||null})),table1Fixture:config.table1Fixture??part.table1Fixture??'',table2Fixture:config.table2Fixture??part.table2Fixture??''};
}
function formatToolDetail(value){ const detail=value.trim(); return /^\d+(?:[.,]\d+)?$/.test(detail) ? `Ø${detail.replace(',', '.')}` : detail; }
function toolList(part){ const tools=Array.isArray(part.tools) ? part.tools.map(tool=>{const position=normalizeToolPosition(tool.position || tool.magazineCell); return {...tool,position,magazineCell:position};}) : (part.tool || '').split('\n').filter(Boolean).map(line=>{const match=line.match(/^(T\S+)\s*-\s*([^()]+)(?:\s*\((.*)\))?$/); return {position:match?.[1] || '',magazineCell:match?.[1] || '', type:toolTypes.find(type=>(match?.[2] || '').toLowerCase().includes(type.toLowerCase())) || 'Другой инструмент', detail:match?.[3] || match?.[2] || line};}); return tools.sort((first,second)=>(Number(first.position.match(/\d+/)?.[0]) || Number.MAX_SAFE_INTEGER)-(Number(second.position.match(/\d+/)?.[0]) || Number.MAX_SAFE_INTEGER)); }
function normalizeToolPosition(value){ const digits=String(value || '').replace(/\D/g,''); return digits ? `T${digits}` : ''; }
function addToolRow(tool={}){ const row=document.createElement('div'); row.className='tool-row'; row.innerHTML=`<input class="tool-position" required placeholder="40" value="${String(tool.position || tool.magazineCell || '').replace(/^T/i,'')}"><select class="tool-type">${toolTypes.map(type=>`<option ${type===tool.type?'selected':''}>${type}</option>`).join('')}</select><input class="tool-detail" required placeholder="Диаметр / описание, например Ø32" value="${tool.detail || ''}"><input class="tool-cell" type="hidden" value="${tool.magazineCell || tool.position || ''}"><button type="button" class="remove-tool" title="Удалить инструмент">×</button>`; $('toolRows').appendChild(row); row.querySelector('.tool-position').addEventListener('input',event=>{event.target.value=event.target.value.replace(/\D/g,'').slice(0,3); row.querySelector('.tool-cell').value=normalizeToolPosition(event.target.value);}); row.querySelector('.tool-cell').value=normalizeToolPosition(row.querySelector('.tool-position').value); row.querySelector('.remove-tool').addEventListener('click',()=>{if($('toolRows').children.length>1)row.remove()}); }
function save(){ if(!cloudReady || !navigator.onLine){toast('Для изменений подключитесь к интернету');return;} localStorage.setItem('brigada-data', JSON.stringify(data)); localStorage.setItem('brigada-data-version', dataVersion); if(cloudReady)cloudDataRef.set({machines:data.machines,parts:data.parts,defectRecords:data.defectRecords,toolTypes:data.toolTypes,updatedAt:firebase.firestore.FieldValue.serverTimestamp(),updatedBy:cloudUser?.email || ''},{merge:true}).catch(error=>toast(`Ошибка синхронизации: ${firebaseErrorMessage(error)}`)); }
async function loadCloudData(){ await persistenceReady; const snapshot=await cloudDataRef.get(); const usersSnapshot=await cloudUsersRef.get(); if(snapshot.exists){ const remote=snapshot.data(); data={machines:Array.isArray(remote.machines)?remote.machines:[],parts:Array.isArray(remote.parts)?remote.parts:[],defectRecords:Array.isArray(remote.defectRecords)?remote.defectRecords:[],toolTypes:Array.isArray(remote.toolTypes)&&remote.toolTypes.length?[...new Set(remote.toolTypes.filter(Boolean).map(String))]:[...defaultToolTypes],users:{}}; } else throw new Error('Общая база не найдена. Автоматическое создание отключено для защиты данных'); toolTypes=data.toolTypes; usersSnapshot.forEach(userDoc=>{const user=userDoc.data(); const code=user.code || userDoc.id; data.users[code]={...user,code,email:user.email || `${code}@gezbrigada.local`};}); const profile=cloudUser.email.toLowerCase()===adminEmail ? {role:'setter',active:true} : Object.values(data.users).find(user=>user.email?.toLowerCase()===cloudUser.email.toLowerCase()); if(!profile || profile.active===false)throw new Error('access-denied'); role=profile.role || 'operator'; cloudReady=true; localStorage.setItem('brigada-data',JSON.stringify(data)); showApp(); render(); }
function firebaseErrorMessage(error){ const messages={'auth/invalid-credential':'Неверный код или пароль.','auth/user-not-found':'Пользователь не найден.','auth/wrong-password':'Неверный пароль.','auth/invalid-email':'Некорректный email.','auth/operation-not-allowed':'В Firebase не включён вход по Email/Password.','auth/unauthorized-domain':'Домен GitHub Pages не добавлен в Firebase Authorized domains.','auth/network-request-failed':'Нет соединения с Firebase. Проверьте интернет и Authorized domains в Firebase.','permission-denied':'Нет прав доступа к Firestore.','failed-precondition':'Firestore не настроен или не создан.','unavailable':'Firebase временно недоступен.','access-denied':'Доступ для этого пользователя не настроен администратором.'}; return messages[error.code] || `Ошибка Firebase (${error.code || 'unknown'}). ${error.message || ''}`.trim(); }
function showAuth(message=''){ $('authView').classList.remove('hidden'); $('appShell').classList.add('hidden'); if(message)$('authMessage').textContent=message; }
function showApp(){ $('authView').classList.add('hidden'); $('appShell').classList.remove('hidden'); }
function authLogin(value){ const login=value.trim(); return /^\d{6}$/.test(login) ? `${login}@gezbrigada.local` : login; }
function generatedUserEmail(){ const code=$('userCode')?.value.trim() || ''; return /^\d{6}$/.test(code) ? `${code}@gezbrigada.local` : ''; }
function renderUsers(){ if(!$('userRows'))return; const users=Object.entries(data.users || {}); $('userResultsLabel').textContent=`${users.length} ${users.length===1?'пользователь':'пользователей'}`; $('userRows').innerHTML=users.length ? users.map(([id,user])=>{const code=user.code || id; const email=user.email || `${code}@gezbrigada.local`; return `<tr><td>${user.name || '—'}</td><td>${code}</td><td>${email}</td><td>${user.role==='setter'?'Наладчик':user.role==='foreman'?'Бригадир':'Оператор'}</td><td>${user.active===false?'Отключён':'Активен'}</td><td class="defect-actions"><button type="button" class="icon-btn edit-user-btn" data-user-code="${code}">Изменить</button><button type="button" class="icon-btn delete-user-btn" data-user-code="${code}">${user.active===false?'Удалить профиль':'Отключить'}</button></td></tr>`;}).join('') : '<tr><td colspan="6" class="empty-state">Пользователи ещё не добавлены</td></tr>'; }
function renderToolTypes(){ if(!$('toolTypeRows'))return; $('toolTypeRows').innerHTML=toolTypes.map(type=>`<div class="tool-type-row"><span>${type}</span><div><button type="button" class="icon-btn edit-tool-type-btn" data-tool-type="${type}">Изменить</button><button type="button" class="icon-btn delete-tool-type-btn" data-tool-type="${type}">Удалить</button></div></div>`).join(''); }
function editUser(user){ $('userForm').dataset.editCode=user.code; $('userName').value=user.name || ''; $('userCode').value=user.code; $('userCode').readOnly=true; $('userPassword').required=false; $('userPassword').placeholder='Оставьте пустым, чтобы не менять'; $('userPassword').value=''; $('userRole').value=user.role || 'operator'; $('userActive').checked=user.active!==false; $('generatedUserEmail').value=user.email; $('userSubmit').textContent='Сохранить изменения'; }
function resetUserForm(){ delete $('userForm').dataset.editCode; $('userForm').reset(); $('userCode').readOnly=false; $('userPassword').required=false; $('userPassword').placeholder='Минимум 6 символов'; $('generatedUserEmail').value=''; $('userSubmit').textContent='＋ Создать пользователя'; }
function todayISO(){ return new Date().toISOString().slice(0,10); }
function defectPartOptions(){ return data.parts.map(part=>`<option value="${part.id}">${part.name} · ${part.code}</option>`).join(''); }
function updateDefectPartCode(){ const part=data.parts.find(item=>item.id===$('defectPart')?.value); if($('defectCode'))$('defectCode').value=part?.code || ''; }
function renderDefects(){ if(!$('defectPart'))return; const selected=$('defectPart').value; $('defectPart').innerHTML=defectPartOptions(); $('defectPart').value=data.parts.some(part=>part.id===selected) ? selected : data.parts[0]?.id || ''; updateDefectPartCode(); const records=[...data.defectRecords].sort((first,second)=>second.date.localeCompare(first.date)); $('defectResultsLabel').textContent=`${records.length} ${records.length===1?'запись':'записей'}`; $('defectRows').innerHTML=records.length ? records.map(record=>`<tr><td>${new Intl.DateTimeFormat('ru-RU').format(new Date(`${record.date}T00:00:00`))}</td><td>${record.partName}</td><td>${record.partCode}</td><td>${record.foundry}</td><td>${record.forging}</td><td>${record.mechanical}</td><td class="defect-explanation-cell">${record.explanation || '—'}</td><td class="defect-actions"><button type="button" class="icon-btn edit-defect-btn" data-defect-id="${record.id}">Изменить</button><button type="button" class="icon-btn delete-defect-btn" data-defect-id="${record.id}">Удалить</button></td></tr>`).join('') : '<tr><td colspan="8" class="empty-state">Записей пока нет</td></tr>'; }
function editDefect(record){ $('defectForm').dataset.editId=record.id; $('defectDate').value=record.date; $('defectPart').value=record.partId; updateDefectPartCode(); $('foundryDefect').value=record.foundry; $('forgingDefect').value=record.forging; $('mechanicalDefect').value=record.mechanical; $('defectExplanation').value=record.explanation || ''; $('defectSubmit').textContent='Сохранить изменения'; }
function resetDefectForm(){ delete $('defectForm').dataset.editId; $('defectDate').value=todayISO(); $('foundryDefect').value=0; $('forgingDefect').value=0; $('mechanicalDefect').value=0; $('defectExplanation').value=''; $('defectSubmit').textContent='＋ Добавить запись'; }
function render(){
  renderTasks();
  const query = $('searchInput').value.trim().toLowerCase(); const machine = $('machineFilter').value;
  const filtered = data.parts.filter(part => (!query || `${part.name} ${part.code}`.toLowerCase().includes(query)) && (machine === 'all' || (machine === 'none' ? !part.machineId : part.machineId === machine || Boolean(part.machineConfigs?.[machine])))).sort((a,b)=>String(a.name||'').localeCompare(String(b.name||''),'ru',{sensitivity:'base',numeric:true})||String(a.code||'').localeCompare(String(b.code||''),'ru',{numeric:true}));
  $('partsCount').textContent = data.parts.length; $('machinesCount').textContent = data.machines.length; $('statParts').textContent = data.parts.length; $('statMachines').textContent = data.machines.length; $('resultsLabel').textContent = `${filtered.length} ${filtered.length === 1 ? 'запись' : 'записей'}`;
  $('permissionHint').textContent = role==='foreman'?'Режим бригадира · полный доступ':canEditProduction()?'Режим наладчика · полный доступ':'Режим оператора · просмотр'; $('avatar').textContent = role==='foreman'?'БР':canEditProduction()?'НЛ':'ОП'; document.querySelectorAll('.setter-only').forEach(el => el.classList.toggle('hidden', !canEditProduction()));
  $('partsGrid').innerHTML = filtered.length ? filtered.map(partCard).join('') : '<div class="empty-state">По вашему запросу ничего не найдено.</div>';
  const machines=sortedMachines(); const current = $('machineFilter').value; $('machineFilter').innerHTML = '<option value="all">Все станки</option><option value="none">Без станка</option>' + machines.map(m => `<option value="${m.id}">${m.number} · ${m.name}</option>`).join(''); $('machineFilter').value = current==='none'||data.machines.some(m => m.id === current) ? current : 'all';
  $('partMachine').innerHTML = machines.map(m => `<option value="${m.id}">${m.number} · ${m.name}</option>`).join(''); $('machineList').innerHTML = machines.map(m => `<article class="machine-row"><div><h3>${m.name}</h3><p>Станок ${m.number}</p></div>${canEditProduction() ? `<div class="card-actions"><button class="icon-btn edit-machine-btn" data-id="${m.id}">Изменить</button><button class="icon-btn delete-machine-btn" data-id="${m.id}">Удалить</button></div>` : ''}</article>`).join('');
  updatePageHeading();
  renderDefects();
  document.querySelectorAll('.admin-only').forEach(element=>element.classList.toggle('hidden',!canEditProduction())); if($('databaseBackupPanel'))$('databaseBackupPanel').classList.toggle('hidden',!isDatabaseBackupAdmin()); if($('newPartsImportPanel'))$('newPartsImportPanel').classList.toggle('hidden',!isDatabaseBackupAdmin()); $('userManagement').classList.toggle('hidden',!canManageUsers()); renderUsers(); renderToolTypes();
}
function partCard(part){ return `<article class="part-card part-tile" data-open-part="${part.id}"><h3>${part.name} ${part.isNew?'<span style="background:#187b50;color:white;border-radius:6px;padding:3px 7px;font-size:11px;vertical-align:middle">НОВОЕ</span>':''}</h3><span class="part-code">${part.code||'Без кода'}</span><span class="open-hint">Выбрать станок →</span>${!canEditProduction() ? '' : `<div class="card-actions"><button class="icon-btn edit-btn" data-id="${part.id}">Изменить</button><button class="icon-btn delete-btn" data-id="${part.id}">Удалить</button></div>`}</article>`; }
let workflowPart; let workflowMode = 'quick'; let workflowStep = 0; let workflowMachineId = ''; let workflowMeasuredTools = new Set();
const workflowSteps = [
  { title: 'Проверка приспособления', label: 'ПРИСПОСОБЛЕНИЕ', text: 'Проверьте номер приспособления, его установку и соответствие рабочему столу станка.', value: part => [part.table1Fixture,part.table2Fixture].map((fixture,index)=>fixtureValue(fixture,index)).filter(Boolean).join('') || '<span class="fixture-check-row"><strong>Приспособления не заданы</strong></span>' },
  { title: 'Проверка инструмента', label: 'ИНСТРУМЕНТ И ЯЧЕЙКИ', text: 'Убедитесь, что инструмент установлен в правильную ячейку и соответствует карте детали.', value: part => `${part.tool} · ${part.cell}` },
  { title: 'Замер инструмента', label: 'ИЗМЕРЕНИЕ', text: 'Выполните замер инструмента на станке и внесите полученные значения в таблицу коррекций.', value: part => `T${part.cell?.match(/\d+/)?.[0] || '04'} · длина 86.420 · радиус 6.000` },
  { title: 'Проверка нулевых координат', label: 'НУЛЬ ДЕТАЛИ', text: 'Проверьте привязку детали и убедитесь, что рабочий ноль соответствует карте запуска.', value: part => `<div class="coordinate-table setter-coordinate-grid">${coordinateRows(part)}</div>` }
];
function openWorkflow(part){ if(part?.isNew && cloudReady && navigator.onLine){part.isNew=false; cloudDb.runTransaction(async tx=>{const snap=await tx.get(cloudDataRef);if(!snap.exists)return;const parts=snap.data().parts||[];const index=parts.findIndex(p=>p.id===part.id);if(index>=0&&parts[index].isNew){parts[index]={...parts[index],isNew:false};tx.update(cloudDataRef,{parts,updatedAt:firebase.firestore.FieldValue.serverTimestamp()});}}).then(()=>render()).catch(()=>{part.isNew=true;render();toast('Не удалось снять отметку «НОВОЕ»');});render();} workflowVariant=''; workflowPart=part; workflowMode='quick'; workflowStep=0; workflowMachineId=''; workflowMeasuredTools=new Set(); $('workflowBackdrop').classList.remove('hidden'); $('workflowTitle').textContent=part.name; $('workflowCode').textContent=part.code; const machines=machinesForPart(part); $('workflowMachines').innerHTML=machines.length ? machines.map(machine=>`<button type="button" class="machine-choice-btn" data-machine-id="${machine.id}"><strong>${machine.number}</strong><span>${machine.name}</span></button>`).join('') : '<div class="empty-state">Для этой детали пока нет станков с заполненной программой.</div>'; renderWorkflow(); }
function coordinateList(part){ if(Array.isArray(part.coordinates)) return part.coordinates.slice(0,2); return blankCoordinates.map(coordinate=>({...coordinate})); }
function hasFixture(value){ return String(value || '').trim() !== '' && String(value).trim() !== '0'; }
function fixtureValue(fixture,index){ return hasFixture(fixture) ? `<span class="fixture-check-row"><b>Стол ${index + 1}</b><strong>${fixture}</strong></span>` : ''; }
function partForWorkflow(){
 const part=activePart(workflowPart,workflowMachineId);
 if(!part.hasSides)return part;
 const variant=part.variants?.[workflowVariant];
 return {
  ...part,
  table1Fixture:escapeHtml(variant?.fixtureCode1 || ''),
  table2Fixture:escapeHtml(variant?.fixtureCode2 || ''),
  coordinates:part.variantCoordinates?.[workflowVariant] || [],
  showAllCoordinateRows:true,
 };
}

function coordinateRows(part){ return coordinateList(part).map((coordinate,index)=>({coordinate,index})).filter(item=>(part.showAllCoordinateRows || hasFixture(item.index ? part.table2Fixture : part.table1Fixture)) && (item.coordinate.point || item.coordinate.x || item.coordinate.y || item.coordinate.z || item.coordinate.b)).map(item=>`<article class="coordinate-card"><header><strong>${escapeHtml(item.coordinate.point || `P${String(item.index+13).padStart(3,'0')}`)}</strong></header><div><span><em>X</em>${escapeHtml(item.coordinate.x || (part.showAllCoordinateRows ? '—' : '0.000'))}</span><span><em>Y</em>${escapeHtml(item.coordinate.y || (part.showAllCoordinateRows ? '—' : '0.000'))}</span><span><em>Z</em>${escapeHtml(item.coordinate.z || (part.showAllCoordinateRows ? '—' : '0.000'))}</span><span><em>B</em>${escapeHtml(item.coordinate.b || (part.showAllCoordinateRows ? '—' : '0.000'))}</span></div></article>`).join('') || '<div class="empty-state">Точки не заданы</div>'; }
function addCoordinateRow(container,coordinate={}){ const row=document.createElement('article'); row.className='coordinate-card coordinate-editor-card coordinate-editor-row'; row.dataset.coordinateIndex=coordinate.coordinateIndex ?? ''; row.innerHTML=`<header><label class="coordinate-point-field"><span>Название точки</span><input class="coordinate-point" placeholder="P013" value="${escapeHtml(coordinate.point || '')}"></label><select class="coordinate-system" hidden><option selected>G54</option></select></header><div><label><em>X</em><input class="coordinate-x" placeholder="0.000" value="${escapeHtml(coordinate.x || '')}"></label><label><em>Y</em><input class="coordinate-y" placeholder="0.000" value="${escapeHtml(coordinate.y || '')}"></label><label><em>Z</em><input class="coordinate-z" placeholder="0.000" value="${escapeHtml(coordinate.z || '')}"></label><label><em>B</em><input class="coordinate-b" placeholder="0.000" value="${escapeHtml(coordinate.b || '')}"></label></div>`; container.appendChild(row); }
function syncCoordinateRows(){ document.querySelectorAll('.coordinate-editor-row').forEach(row=>{ const index=Number(row.dataset.coordinateIndex); if(row.closest('[data-coordinate-variant]')?.dataset.coordinateVariant!=='common')return; const fixture=index ? $('partTable2Fixture').value : $('partTable1Fixture').value; row.classList.toggle('hidden',!hasFixture(fixture)); }); }
function toolsMarkup(part){ return `<div class="tool-check-list">${toolList(part).map((tool,index)=>{const key=tool.position || String(index); const measured=workflowMeasuredTools.has(key); return `<button type="button" class="tool-check-row${measured?' measured':''}" data-tool-key="${key}"><strong>${tool.position}</strong><span>${tool.type}</span><b>${tool.detail}</b><small>${measured?'Нужно замерить':'Нажмите, чтобы выбрать для замера'}</small></button>`;}).join('')}</div>`; }
function toolsSummaryMarkup(part){ return `<span class="tool-summary-list">${toolList(part).map(tool=>`<span><b>${tool.position}</b><em>${tool.type}</em><strong>${tool.detail}</strong></span>`).join('')}</span>`; }
function measurementMarkup(part){ return `<label class="measurement-toggle"><input type="checkbox" id="measurementToggle"> Записать замер</label><div class="measurement-list hidden" id="measurementList">${toolList(part).map(tool=>`<div class="measurement-row"><strong>${tool.position}</strong><span>${tool.type} · ${tool.detail}</span><input placeholder="Длина"><input placeholder="Ширина"></div>`).join('')}</div>`; }
function renderWorkflow(){ renderPartPhotoButtons(workflowPart); const toolsOnly=workflowPart.hasSides && !workflowVariant; $('workflowModes').classList.toggle('hidden',toolsOnly); const machineId=workflowMachineId; const machine=machineId==='unassigned'?{name:'Станок не указан',number:'—'}:machineById(machineId); document.querySelectorAll('.machine-choice-btn').forEach(button=>button.classList.toggle('active',button.dataset.machineId===machineId)); document.querySelectorAll('.mode-card').forEach(button=>button.classList.toggle('active',button.dataset.mode===workflowMode)); if(!machineId){ $('workflowMachineInfo').innerHTML='<span>Выберите станок, чтобы открыть карту детали</span>'; $('workflowBody').innerHTML='<div class="empty-state">Данные детали появятся после выбора станка.</div>'; return; } const part=partForWorkflow(); $('workflowMachineInfo').innerHTML=`<strong>${machine?.name || 'Станок не выбран'}</strong><span>Станок ${machine?.number || '—'} · данные карты детали</span>`; if(toolsOnly){
 $('workflowBody').innerHTML=`<section aria-labelledby="workflowToolsTitle"><h3 id="workflowToolsTitle">Инструменты и ячейки</h3><div class="tool-stack">${part.tools.length ? toolsSummaryMarkup(part) : 'Список пока не заполнен'}</div></section><p class="field-note">Выберите вариант детали, чтобы открыть нулевые координаты и карту наладки.</p>`;
 return;
 } if(workflowMode==='quick'){ $('workflowBody').innerHTML=`<div class="quick-summary"><div class="quick-row"><span class="step-number">1</span><div><small>ПРОГРАММА</small><strong>Название программы</strong></div><b>${part.program || machine?.program || '—'}</b></div><div class="quick-row"><span class="step-number">2</span><div><small>ПРИСПОСОБЛЕНИЕ</small><strong>Столы детали</strong></div><b class="fixture-stack">Стол 1 · ${part.table1Fixture || 'Пусто'}<br>Стол 2 · ${part.table2Fixture || 'Пусто'}</b></div><div class="quick-row"><span class="step-number">3</span><div><small>ИНСТРУМЕНТЫ И ЯЧЕЙКИ</small><strong>Проверить по списку</strong></div><b class="tool-stack">${toolsSummaryMarkup(part) || 'Список пока не заполнен'}</b></div><div class="coordinate-block"><div class="quick-row"><span class="step-number">4</span><div><small>НУЛЕВЫЕ КООРДИНАТЫ</small></div></div><div class="coordinate-table">${coordinateRows(part)}</div></div></div>`; } else renderSetterWorkflow(); }
function renderSetterWorkflow(){ const step=workflowSteps[workflowStep]; const part=partForWorkflow(); const progress=Math.round((workflowStep/workflowSteps.length)*100); const value=workflowStep===1 ? toolsMarkup(part) : workflowStep===2 ? measurementMarkup(part) : workflowStep===3 ? step.value(part) : `<strong>${step.value(part)}</strong>`; const valueLabel=workflowStep===3?'':'<span>По карте детали</span>'; $('workflowBody').innerHTML=`<div class="checklist-progress"><div><small>ШАГ ${workflowStep+1} ИЗ ${workflowSteps.length}</small><strong>${progress}% готово</strong></div><div class="progress-line"><span style="width:${progress}%"></span></div></div><div class="check-step"><div class="large-step-number">0${workflowStep+1}</div><div><small>${step.label}</small><h3>${step.title}</h3><p>${step.text}</p><div class="check-value"><span class="value-label">${valueLabel}</span>${value}</div><label class="confirm-check"><input type="checkbox" id="stepConfirmed"> Я проверил этот пункт</label></div></div><div class="workflow-actions"><button class="secondary-btn" id="backStep" ${workflowStep===0?'disabled':''}>← Назад</button><button class="primary-btn" id="nextStep">${workflowStep===workflowSteps.length-1?'Завершить наладку':'Далее →'}</button></div>`; }
function fillPartMachineConfig(part,machineId){ const config=activePart(part,machineId); $('partProgram').value=config.program || machineById(machineId)?.program || ''; $('partTable1Fixture').value=part.table1Fixture || ''; $('partTable2Fixture').value=part.table2Fixture || ''; $('toolRows').innerHTML=''; const tools=config.tools?.length ? config.tools : toolList(config); (tools.length ? tools : [{}]).forEach(addToolRow); fillCoordinateEditor(config); }

function fillCoordinateEditor(config){
 $('coordinateRows').replaceChildren();
 for(const side of ['common','left','right']){
  const group=document.createElement('div');
  group.dataset.coordinateVariant=side;
  if(side!=='common'){
   const heading=document.createElement('strong');
   heading.dataset.coordinateHeading=side;
   group.appendChild(heading);
  }
  const coordinates=side==='common' ? config.coordinates : config.variantCoordinates?.[side];
  blankCoordinates.forEach((blank,index)=>addCoordinateRow(group,{...blank,...coordinates?.[index],coordinateIndex:index}));
  $('coordinateRows').appendChild(group);
 }
 syncCoordinateEditor();
 syncCoordinateRows();
}

function syncCoordinateEditor(){
 const paired=$('partHasSides').checked;
 for(const group of $('coordinateRows').children){
  const side=group.dataset.coordinateVariant;
  group.classList.toggle('hidden',paired===(side==='common'));
  if(side!=='common'){
   const label=$(variantFields[side].label).value.trim() || partPhotoSides[side];
   group.querySelector('[data-coordinate-heading]').textContent=label;
  }
 }
}

function readCoordinates(side){
 return [...$('coordinateRows').querySelectorAll(`[data-coordinate-variant="${side}"] .coordinate-editor-row`)].map(row=>
  Object.fromEntries(['point','system','x','y','z','b'].map(field=>[field,row.querySelector(`.coordinate-${field}`).value.trim()])));
}

function openModal(part){ $('modalBackdrop').classList.remove('hidden'); $('modalTitle').textContent = part ? 'Изменить деталь' : 'Новая деталь'; $('partId').value = part?.id || ''; $('partName').value = part?.name || ''; $('partCode').value = part?.code || ''; $('partHasSides').checked = part?.hasSides === true; fillPartVariants(part); $('partMachine').value = part?.machineId || data.machines[0]?.id || ''; fillPartMachineConfig(part || {},$('partMachine').value); document.querySelectorAll('#partForm input,#partForm select,#addToolBtn').forEach(el=>el.disabled=!canEditProduction()); }
function openMachineModal(machine){ $('machineModalBackdrop').classList.remove('hidden'); $('machineModalTitle').textContent=machine?'Изменить станок':'Новый станок'; $('machineId').value=machine?.id||''; $('machineName').value=machine?.name||''; $('machineNumber').value=machine?.number||''; }
function closeModal(){ $('modalBackdrop').classList.add('hidden'); }
function toast(message){ $('toast').textContent=message; $('toast').classList.add('show'); setTimeout(()=>$('toast').classList.remove('show'),2400); }
$('today').textContent = new Intl.DateTimeFormat('ru-RU',{day:'2-digit',month:'2-digit',year:'numeric'}).format(new Date());
$('defectDate').value=todayISO(); $('defectPart').addEventListener('change',updateDefectPartCode); $('defectForm').addEventListener('submit',e=>{e.preventDefault(); const part=data.parts.find(item=>item.id===$('defectPart').value); if(!part)return; const values={date:$('defectDate').value,partId:part.id,partName:part.name,partCode:part.code,foundry:Number($('foundryDefect').value)||0,forging:Number($('forgingDefect').value)||0,mechanical:Number($('mechanicalDefect').value)||0,explanation:$('defectExplanation').value.trim()}; const editId=$('defectForm').dataset.editId; const record=data.defectRecords.find(item=>item.id===editId); if(record)Object.assign(record,values); else data.defectRecords.push({id:'d'+Date.now(),...values}); save(); renderDefects(); resetDefectForm(); toast(record?'Запись брака изменена':'Запись брака добавлена'); });
$('userCode').addEventListener('input',event=>{event.target.value=event.target.value.replace(/\D/g,'').slice(0,6); $('generatedUserEmail').value=generatedUserEmail();}); userForm.addEventListener('submit',async event=>{event.preventDefault(); if(!canManageUsers()){toast('������ ������ ��� ��������������');return;} const editCode=event.target.dataset.editCode; const code=userCode.value.trim(); const password=employeePassword(code); const email=generatedUserEmail() || data.users[editCode]?.email; if(!/^\d{6}$/.test(code)){toast('��� ������ �������� ����� �� 6 ����');return;} const button=event.target.querySelector('button'); button.disabled=true; try{if(editCode){const user={...data.users[editCode],name:userName.value.trim(),role:userRole.value,active:userActive.checked}; await cloudUsersRef.doc(editCode).set(user); data.users[editCode]=user; resetUserForm(); toast('������� ������������ �������');}else{const existing=data.users[code]; if(existing){if(existing.active!==false){toast('����� ��� ��� ����������');return;} const user={...existing,name:userName.value.trim(),role:userRole.value,active:userActive.checked}; await cloudUsersRef.doc(code).set(user); data.users[code]=user; resetUserForm(); toast('������ ������������ ������������. ������ Firebase �� �������.');}else{try{const credential=await adminAuth.createUserWithEmailAndPassword(email,password); const user={uid:credential.user.uid,name:userName.value.trim(),code,email,role:userRole.value,active:userActive.checked}; await cloudUsersRef.doc(code).set(user); data.users[code]=user; await adminAuth.signOut(); resetUserForm(); toast('������������ ������');}catch(error){if(error.code!=='auth/email-already-in-use')throw error; try{const credential=await adminAuth.signInWithEmailAndPassword(email,password); const user={uid:credential.user.uid,name:userName.value.trim(),code,email,role:userRole.value,active:userActive.checked}; await cloudUsersRef.doc(code).set(user); data.users[code]=user; await adminAuth.signOut(); resetUserForm(); toast('������� ������������ ������������. ������������ ����� ����� � ���� �������.');}catch(restoreError){if(adminAuth.currentUser)await adminAuth.signOut(); toast('������� Firebase ��� ����������, �� ������ �� �������. ����������� ������� ������ ��� ������� ������� � Firebase Console → Authentication → Users.');}}}} renderUsers();}catch(error){toast(firebaseErrorMessage(error));}finally{button.disabled=false;}});
$('addPartBtn').addEventListener('click',()=>openModal()); $('closeModal').addEventListener('click',closeModal); $('cancelModal').addEventListener('click',closeModal); $('modalBackdrop').addEventListener('click',e=>{if(e.target===$('modalBackdrop'))closeModal()}); $('searchInput').addEventListener('input',render); $('machineFilter').addEventListener('change',render); $('clearSearch').addEventListener('click',()=>{$('searchInput').value='';$('machineFilter').value='all';render()});
$('addMachineBtn').addEventListener('click',()=>openMachineModal()); $('closeMachineModal').addEventListener('click',()=> $('machineModalBackdrop').classList.add('hidden')); $('cancelMachineModal').addEventListener('click',()=> $('machineModalBackdrop').classList.add('hidden')); $('machineModalBackdrop').addEventListener('click',e=>{if(e.target===$('machineModalBackdrop'))$('machineModalBackdrop').classList.add('hidden')}); $('machineNumber').addEventListener('blur',e=>{e.target.value=formatMachineNumber(e.target.value)}); $('machineForm').addEventListener('submit',e=>{e.preventDefault(); const id=$('machineId').value; const values={name:$('machineName').value.trim(),number:formatMachineNumber($('machineNumber').value)}; if(id)Object.assign(machineById(id),values); else data.machines.push({id:'m'+Date.now(),...values,program:''}); save();$('machineModalBackdrop').classList.add('hidden');render();toast(id?'Станок обновлён':'Станок добавлен');});
document.querySelectorAll('.nav-item').forEach(button=>button.addEventListener('click',()=>{document.querySelectorAll('.nav-item').forEach(item=>item.classList.remove('active'));button.classList.add('active'); $('partsView').classList.toggle('hidden',button.dataset.view!=='parts'); $('machinesView').classList.toggle('hidden',button.dataset.view!=='machines'); $('statisticsView').classList.toggle('hidden',button.dataset.view!=='statistics'); $('defectsView').classList.toggle('hidden',button.dataset.view!=='defects'); $('adminView').classList.toggle('hidden',button.dataset.view!=='admin'); $('searchInput').closest('.toolbar').classList.toggle('hidden',button.dataset.view!=='parts'); if(button.dataset.view==='defects')renderDefects(); if(button.dataset.view==='admin')renderUsers();}));
document.addEventListener('click',e=>{ const toolRow=e.target.closest('.tool-check-row'); if(toolRow){const key=toolRow.dataset.toolKey;if(workflowMeasuredTools.has(key)){if(confirm('Убрать отметку «Нужно замерить» у этого инструмента?')){workflowMeasuredTools.delete(key);renderWorkflow();}}else{workflowMeasuredTools.add(key);renderWorkflow();}return;} const toolType=e.target.dataset.toolType; if(toolType && e.target.classList.contains('edit-tool-type-btn')){const replacement=prompt('Новое название типа инструмента:',toolType)?.trim();if(!replacement || replacement===toolType)return;if(toolTypes.some(type=>type.toLowerCase()===replacement.toLowerCase())){toast('Такой тип уже существует');return;}toolTypes=toolTypes.map(type=>type===toolType?replacement:type);data.toolTypes=toolTypes;save();renderToolTypes();toast('Тип инструмента изменён');return;} if(toolType && e.target.classList.contains('delete-tool-type-btn')){if(toolTypes.length<=1){toast('Должен остаться хотя бы один тип инструмента');return;} toolTypes=toolTypes.filter(type=>type!==toolType); data.toolTypes=toolTypes; save(); renderToolTypes(); toast('Тип инструмента удалён'); return;} const userCode=e.target.dataset.userCode; if(userCode && e.target.classList.contains('edit-user-btn')){if(data.users[userCode])editUser(data.users[userCode]);return;} if(userCode && e.target.classList.contains('delete-user-btn')){if(confirm('Отключить доступ этого пользователя? Аккаунт Firebase сохранится для безопасного восстановления.')){const user={...data.users[userCode],active:false};cloudUsersRef.doc(userCode).set(user).then(()=>{data.users[userCode]=user;renderUsers();toast('Доступ пользователя отключён');}).catch(error=>toast(`Не удалось отключить пользователя: ${firebaseErrorMessage(error)}`));}return;} const defectId=e.target.dataset.defectId; if(defectId && e.target.classList.contains('edit-defect-btn')){const record=data.defectRecords.find(item=>item.id===defectId); if(record)editDefect(record); return;} if(defectId && e.target.classList.contains('delete-defect-btn')){if(confirm('Удалить эту запись брака?')){data.defectRecords=data.defectRecords.filter(item=>item.id!==defectId);save();renderDefects();toast('Запись брака удалена');} return;} const card=e.target.closest('[data-open-part]'); if(card && !e.target.closest('.card-actions'))openWorkflow(data.parts.find(item=>item.id===card.dataset.openPart)); const id=e.target.dataset.id; if(!id)return; const part=data.parts.find(item=>item.id===id); if(e.target.classList.contains('edit-machine-btn'))openMachineModal(machineById(id)); if(e.target.classList.contains('delete-machine-btn') && confirm('Удалить этот станок?')){data.machines=data.machines.filter(item=>item.id!==id);data.parts=data.parts.filter(item=>item.machineId!==id);save();render();toast('Станок удалён');} if(!part)return; if(e.target.classList.contains('edit-btn'))openModal(part); if(e.target.classList.contains('insert-btn')){const tool=prompt('Укажите новую пластинку / инструмент:',part.tool);if(tool && tool!==part.tool){part.tool=tool;save();render();toast('Пластинка обновлена');}} if(e.target.classList.contains('delete-btn') && confirm(`Удалить деталь «${part.name}»?`)){data.parts=data.parts.filter(item=>item.id!==id);save();render();toast('Деталь удалена');}});
$('closeWorkflow').addEventListener('click',()=> $('workflowBackdrop').classList.add('hidden')); $('workflowBackdrop').addEventListener('click',e=>{if(e.target===$('workflowBackdrop'))$('workflowBackdrop').classList.add('hidden');const machineButton=e.target.closest('.machine-choice-btn');if(machineButton && machineButton.dataset.machineId!==workflowMachineId){workflowMachineId=machineButton.dataset.machineId;workflowStep=0;workflowMeasuredTools=new Set();renderWorkflow()}});
document.querySelectorAll('.mode-card').forEach(button=>button.addEventListener('click',()=>{workflowMode=button.dataset.mode;workflowStep=0;renderWorkflow()}));
document.addEventListener('click',e=>{if(e.target.id==='quickDone'){toast('Проверка завершена, станок готов к работе');$('workflowBackdrop').classList.add('hidden')} if(e.target.id==='backStep'){workflowStep=Math.max(0,workflowStep-1);renderWorkflow()} if(e.target.id==='nextStep'){if(!$('stepConfirmed')?.checked){toast('Подтвердите текущий пункт чеклиста');return} if(workflowStep===workflowSteps.length-1){toast('Наладка завершена, станок готов к работе');$('workflowBackdrop').classList.add('hidden')}else{workflowStep++;renderWorkflow()}}});
document.addEventListener('input',e=>{if(e.target.id==='partTable1Fixture' || e.target.id==='partTable2Fixture')syncCoordinateRows()}); document.addEventListener('change',e=>{if(e.target.id==='measurementToggle')$('measurementList').classList.toggle('hidden',!e.target.checked);if(e.target.id==='partMachine' && canEditProduction()){const part=data.parts.find(item=>item.id===$('partId').value);fillPartMachineConfig(part || {},e.target.value)}if(e.target.id==='partTable1Fixture' || e.target.id==='partTable2Fixture')syncCoordinateRows()});
document.querySelector('.remove-part-machine').addEventListener('click',()=>{if(!canEditProduction())return; const part=data.parts.find(item=>item.id===$('partId').value); const machineId=$('partMachine').value; if(!part || !machineId)return; if(!confirm(`Убрать станок ${machineById(machineId)?.number || ''} из детали?`))return; part.excludedMachineIds=[...(part.excludedMachineIds || []).filter(id=>id!==machineId),machineId]; delete part.machineConfigs?.[machineId]; if(part.machineId===machineId){const next=machinesForPart(part)[0]; part.machineId=next?.id || ''; if(!next){part.program='';part.tools=[];part.tool='';part.coordinates=[];part.zero='';}} save();render();openModal(part);toast('Станок убран из детали');});
$('addToolBtn').addEventListener('click',()=>addToolRow());
$('partForm').addEventListener('submit',e=>{e.preventDefault(); const id=$('partId').value; const tools=[...document.querySelectorAll('.tool-row')].map(row=>({photoId:row.dataset.photoId||'',position:row.querySelector('.tool-position').value.trim(),type:row.querySelector('.tool-type').value,detail:formatToolDetail(row.querySelector('.tool-detail').value),magazineCell:row.querySelector('.tool-cell').value.trim()})); const coordinates=readCoordinates('common'); const first=coordinates[0] || {}; const machineId=$('partMachine').value; const machineConfig={variantCoordinates:{left:readCoordinates('left'),right:readCoordinates('right')},program:$('partProgram').value.trim(),tools,tool:tools.map(item=>`${item.position} - ${item.type} (${item.detail})`).join('\n'),coordinates,zero:`${first.system || 'G54'} · X${first.x || '0.000'} Y${first.y || '0.000'} Z${first.z || '0.000'}`,cell:tools.map(item=>item.magazineCell).filter(Boolean).join('–')}; const values={name:$('partName').value.trim(),code:$('partCode').value.trim(),hasSides:$('partHasSides').checked, variants:readPartVariants(data.parts.find(part=>part.id===id)),table1Fixture:$('partTable1Fixture').value.trim(),table2Fixture:$('partTable2Fixture').value.trim(),excludedMachineIds:(data.parts.find(p=>p.id===id)?.excludedMachineIds || []).filter(existingId=>existingId!==machineId)}; if(id){const part=data.parts.find(p=>p.id===id);Object.assign(part,values);saveMachineConfig(part,machineId,machineConfig)}else data.parts.push({id:'p'+Date.now(),...values,machineId,machineConfigs:{[machineId]:machineConfig}}); save();closeModal();render();toast(id?'Данные карты станка обновлены':'Деталь добавлена');});
$('toolTypeForm').addEventListener('submit',e=>{e.preventDefault();if(!canEditProduction())return;const name=$('toolTypeName').value.trim();if(!name)return;if(toolTypes.some(type=>type.toLowerCase()===name.toLowerCase())){toast('Такой тип уже существует');return;}toolTypes=[...toolTypes,name];data.toolTypes=toolTypes;save();$('toolTypeForm').reset();renderToolTypes();toast('Тип инструмента добавлен');});
$('resetData').remove();
$('logoutBtn').addEventListener('click',()=>cloudAuth.signOut());
function employeePassword(code){return code.split('').reverse().join('');}
function syncLoginFields(){
 const employee=/^\d{6}$/.test($('authEmail').value.trim());
 const email=$('authEmail').value.includes('@');
 $('authPassword').closest('label').classList.toggle('hidden',!email);
 $('authPassword').required=email;
 $('legacyLogin').classList.toggle('hidden',!employee);
 $('legacyPasswordLabel').classList.toggle('hidden',!employee||!$('legacyLoginToggle').checked);
 $('legacyPassword').required=employee&&$('legacyLoginToggle').checked;
}
$('authEmail').addEventListener('input',syncLoginFields);
$('legacyLoginToggle').addEventListener('change',syncLoginFields);
$('authForm').addEventListener('submit',async event=>{
 event.preventDefault();const button=event.target.querySelector('button');const login=$('authEmail').value.trim();
 const employee=/^\d{6}$/.test(login);
 if(!employee&&login.toLowerCase()!==adminEmail){$('authMessage').textContent='Введите 6 цифр табельного номера или email администратора.';return;}
 button.disabled=true;$('authMessage').textContent='Выполняется вход...';
 try{
   const migrating=employee&&$('legacyLoginToggle').checked;
   const credential=await cloudAuth.signInWithEmailAndPassword(authLogin(login),employee?(migrating?$('legacyPassword').value:employeePassword(login)):$('authPassword').value);
   if(migrating){await credential.user.updatePassword(employeePassword(login));toast('Готово. Теперь для входа нужен только табельный номер');}
   $('authForm').reset();syncLoginFields();
 }catch(error){$('authMessage').textContent=employee?'Не удалось войти. Проверьте табельный номер. Для существующего аккаунта выберите «Первый вход со старым паролем». '+firebaseErrorMessage(error):firebaseErrorMessage(error);}
 finally{button.disabled=false;}
});
syncLoginFields();
cloudAuth.setPersistence(firebase.auth.Auth.Persistence.LOCAL).catch(error=>toast(`Не удалось сохранить вход: ${firebaseErrorMessage(error)}`)).then(()=>cloudAuth.onAuthStateChanged(async user=>{cloudUser=user; cloudReady=false; if(!user){stopProduction?.();stopAssignments?.();showAuth();return;} $('authUser').textContent=user.email; showCachedApp(user); try{await loadCloudData(); cacheIdentity(user); startLiveData(); syncPushState();}catch(error){showAuth(firebaseErrorMessage(error)); toast(firebaseErrorMessage(error));} }));


const extraRef=cloudDb.collection('appData').doc('assignments');
let assignments=JSON.parse(localStorage.getItem('brigada-tasks')||'[]');
let stopProduction=null,stopAssignments=null;
const escapeHtml=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function cacheIdentity(user){localStorage.setItem('brigada-identity',JSON.stringify({uid:user.uid,role}));}
function showCachedApp(user){
  const identity=JSON.parse(localStorage.getItem('brigada-identity')||'null');
  if(identity?.uid===user.uid){role=identity.role;showApp();render();setConnection('Сохранённая база · проверяем обновления');}
}
function setConnection(text){let el=$('connectionStatus');if(el)el.textContent=text;}
function startLiveData(){
  stopProduction?.();stopAssignments?.();
  stopProduction=cloudDataRef.onSnapshot({includeMetadataChanges:true},snapshot=>{
    if(!snapshot.exists)return;
    const remote=snapshot.data();
    for(const key of ['machines','parts','defectRecords','toolTypes'])if(Array.isArray(remote[key]))data[key]=remote[key];
    toolTypes=data.toolTypes;localStorage.setItem('brigada-data',JSON.stringify(data));localStorage.setItem('brigada-data-version',dataVersion);
    setConnection(snapshot.metadata.fromCache?'Сохранённая база · нет подтверждения сервера':'База обновлена · '+new Date().toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'}));
    render();
  },()=>setConnection('Нет связи · показана сохранённая база'));
  stopAssignments=extraRef.onSnapshot(snapshot=>{assignments=snapshot.data()?.items||[];localStorage.setItem('brigada-tasks',JSON.stringify(assignments));renderTasks();},()=>{});
}
function renderTasks(){
  if(!$('tasksView'))return;
  const canEdit=['setter','foreman'].includes(role);
  $('taskForm').classList.toggle('hidden',!canEdit);
  const selected=$('taskMachine').value;
  $('taskMachine').innerHTML=sortedMachines().map(m=>`<option value="${escapeHtml(m.id)}">${escapeHtml(m.number+' · '+m.name)}</option>`).join('');
  if(data.machines.some(m=>m.id===selected))$('taskMachine').value=selected;

  $('taskList').innerHTML=assignments.slice().sort((a,b)=>a.when.localeCompare(b.when)).map(t=>`<article class="assignment-card"><div><small>${escapeHtml(machineById(t.machineId)?.number||'Станок удалён')} · ${escapeHtml(t.when.replace('T',' '))}</small><h3>${escapeHtml(t.text)}</h3><span>${escapeHtml(taskAuthorName(t))}${t.done?' · Выполнено':''}</span></div>${canEdit?`<div><button class="secondary-btn" data-task-done="${t.id}">${t.done?'Вернуть':'Выполнено'}</button> <button class="secondary-btn" data-task-delete="${t.id}">Удалить</button></div>`:''}</article>`).join('')||'<div class="empty-state">Заданий пока нет</div>';
}
async function mutateTask(action){
  if(!['setter','foreman'].includes(role)||!cloudReady||!navigator.onLine){toast('Для записи подключитесь к интернету');return;}
  try{let created=[];await cloudDb.runTransaction(async tx=>{const snapshot=await tx.get(extraRef);const items=snapshot.data()?.items||[];const next=action(items);created=next.filter(t=>!items.some(old=>old.id===t.id)).map(t=>t.id);tx.set(extraRef,{items:next});});for(const id of created)await queueTaskPush(id);}catch(error){toast(firebaseErrorMessage(error));}
}
$('taskForm').addEventListener('submit',event=>{event.preventDefault();const text=$('taskText').value.trim(),machineId=$('taskMachine').value,when=$('taskWhen').value;if(!text||!machineId||!when)return;mutateTask(items=>[...items,{id:crypto.randomUUID(),text,machineId,when,author:cloudUser.email,authorName:taskAuthorName({author:cloudUser.email}),done:false}]);});
document.addEventListener('click',event=>{const done=event.target.dataset.taskDone,remove=event.target.dataset.taskDelete;if(done)mutateTask(items=>items.map(t=>t.id===done?{...t,done:!t.done}:t));if(remove&&confirm('Удалить задание?'))mutateTask(items=>items.filter(t=>t.id!==remove));});
$('tasksNav').addEventListener('click',()=>{document.querySelectorAll('.content-view').forEach(el=>el.classList.toggle('hidden',el.id!=='tasksView'));document.querySelector('.toolbar').classList.add('hidden');});
function photoKey(tool){return tool.photoId||null;}
function photoButton(tool,index){const hasPhoto=Boolean(photoKey(tool));return `<button type="button" class="tool-photo-button part-media-button ${hasPhoto?'media-present':'media-missing'}" data-photo-index="${index}" title="Фото инструмента" aria-label="Фото инструмента: ${hasPhoto?'добавлено':'не добавлено'}">Фото</button>`;}
const oldToolsSummary=toolsSummaryMarkup;
toolsSummaryMarkup=part=>`<span class="tool-summary-list">${toolList(part).map((tool,index)=>`<span><b>${escapeHtml(tool.position)}</b><em>${escapeHtml(tool.type)}</em><strong>${escapeHtml(tool.detail)}</strong>${tool.photoId||canEditProduction()?photoButton(tool,index):''}</span>`).join('')}</span>`;
toolsMarkup=part=>`<div class="tool-check-list">${toolList(part).map((tool,index)=>`<div class="tool-with-photo"><button type="button" class="tool-check-row${workflowMeasuredTools.has(tool.position)?' measured':''}" data-tool-key="${escapeHtml(tool.position)}"><strong>${escapeHtml(tool.position)}</strong><span>${escapeHtml(tool.type)}</span><b>${escapeHtml(tool.detail)}</b><small>Нажмите, чтобы выбрать для замера</small></button>${tool.photoId||canEditProduction()?photoButton(tool,index):''}</div>`).join('')}</div>`;
const partPhotoSides = {common: '', left: 'Левая', right: 'Правая'};
const partPhotoTypes = {
 part: 'Фото детали',
 drawing: 'Чертёж',
 'fixture-table-1': 'Приспособление · Стол 1',
 'fixture-table-2': 'Приспособление · Стол 2',
};
const variantFields = {
 left: {label: 'partLeftLabel', table1: 'partLeftFixtureCode1', table2: 'partLeftFixtureCode2', legacy: 'partLeftLegacyFixtureCode'},
 right: {label: 'partRightLabel', table1: 'partRightFixtureCode1', table2: 'partRightFixtureCode2', legacy: 'partRightLegacyFixtureCode'},
};
let workflowVariant='';

function showVariantFields(){
 const paired=$('partHasSides').checked;
 $('partVariantFields').classList.toggle('hidden',!paired);
 $('partCommonFixtureFields').classList.toggle('hidden',paired);
}

function fillPartVariants(part){
 for(const [side,fields] of Object.entries(variantFields)){
  $(fields.label).value=part?.variants?.[side]?.label || '';
  const variant=part?.variants?.[side];
  $(fields.table1).value=variant?.fixtureCode1 || '';
  $(fields.table2).value=variant?.fixtureCode2 || '';
  const legacy=variant?.fixtureCode || '';
  $(fields.legacy).textContent=legacy ? `Прежний код без указания стола: ${legacy}` : '';
  $(fields.legacy).classList.toggle('hidden',!legacy || Boolean(variant?.fixtureCode1 && variant?.fixtureCode2));
 }
 showVariantFields();
}

function readPartVariants(part){
 return Object.fromEntries(Object.entries(variantFields).map(([side,fields])=>[side,{
  ...part?.variants?.[side],
  label:$(fields.label).value.trim(),
  fixtureCode1:$(fields.table1).value.trim(),
  fixtureCode2:$(fields.table2).value.trim(),
 }]));
}

function variantLabel(part,side){
 return part.variants?.[side]?.label || partPhotoSides[side];
}

$('partHasSides').addEventListener('change',()=>{
 showVariantFields();
 syncCoordinateEditor();
});
for(const fields of Object.values(variantFields))$(fields.label).addEventListener('input',syncCoordinateEditor);

const partMediaStatus=new Map();
function partMediaKey(partId,side,type){return `part-${partId}-${side}-${type}`;}
function partMediaButton(type,side,label,partId){
 const key=partMediaKey(partId,side,type);
 const status=partMediaStatus.get(key);
 return `<button type="button" class="tool-photo-button part-media-button ${status===false?'media-missing':status===true?'media-present':'media-checking'}" data-part-photo="${type}" data-photo-side="${side}" data-media-key="${key}" aria-label="${label}: ${status===false?'не добавлено':status===true?'добавлено':'проверяется'}">${label}</button>`;
}
async function checkPartMediaButtons(){
 const buttons=[...document.querySelectorAll('#workflowPartPhotos [data-media-key]')];
 await Promise.all(buttons.map(async button=>{
  const key=button.dataset.mediaKey;
  if(!partMediaStatus.has(key)){
   try{
    const snapshot=await cloudDb.collection('appData').doc('photo-'+key).get();
    partMediaStatus.set(key,snapshot.exists&&Boolean(snapshot.data()?.image));
   }catch{return;}
  }
  if(!button.isConnected||button.dataset.mediaKey!==key)return;
  const exists=partMediaStatus.get(key);
  button.classList.toggle('media-missing',!exists);
  button.classList.toggle('media-present',exists);
  button.classList.remove('media-checking');
  const label=button.dataset.mediaLabel||button.textContent;
  button.dataset.mediaLabel=label;
  button.textContent=label;
  button.setAttribute('aria-label',label+': '+(exists?'добавлено':'не добавлено'));
 }));
}
function renderPartPhotoButtons(part){
 const paired=part?.hasSides === true;
 const side=paired ? workflowVariant : 'common';
 const choices=paired ? `<div class="part-variant-picker" role="group" aria-label="Выберите вариант детали">
  <strong>Выберите вариант детали</strong>
  ${Object.keys(variantFields).map(key=>`<button type="button" class="secondary-btn part-variant-option" aria-pressed="${side===key}" data-part-variant="${key}">${escapeHtml(variantLabel(part,key))}</button>`).join('')}
 </div>` : '';
 const photos=part && side ? `
  <div class="part-photo-row">
   ${partMediaButton("part",side,"Фото детали",part.id)}
   ${partMediaButton("drawing",side,"Чертёж",part.id)}
  </div>
  <div class="fixture-photo-grid" role="group" aria-label="Фото приспособления">
   <strong>Приспособление</strong>
   ${partMediaButton("fixture-table-1",side,"Стол 1 · Фото",part.id)}
   ${partMediaButton("fixture-table-2",side,"Стол 2 · Фото",part.id)}
  </div>` : '';
 const variant=paired && side ? part.variants?.[side] : null;
 const fixture=paired && side ? `<div>
  <div>Стол 1 · Код приспособления <strong>${escapeHtml(variant?.fixtureCode1 || 'Не задан')}</strong></div>
  <div>Стол 2 · Код приспособления <strong>${escapeHtml(variant?.fixtureCode2 || 'Не задан')}</strong></div>
  ${variant?.fixtureCode && !(variant.fixtureCode1 && variant.fixtureCode2) ? `<p class="field-note">Прежний код без указания стола: ${escapeHtml(variant.fixtureCode)}</p>` : ''}
 </div>` : '';
 $('workflowPartPhotos').innerHTML=choices+photos+fixture;
 if(part&&side)checkPartMediaButtons();
}

let selectedPhoto=null;

function showPhoto(image){
 $('photoImage').src=image;
 $('photoMessage').textContent='';
}

async function openPhoto(photo){
 selectedPhoto=photo;
 $('photoTitle').textContent=photo.title;
 $('photoImage').alt=photo.title;
 $('photoModal').classList.remove('hidden');
 $('photoImage').removeAttribute('src');
 $('photoMessage').textContent=photo.key ? 'Загрузка фото…' : 'Фото пока не добавлено';
 $('photoUploadActions').classList.toggle('hidden',!canEditProduction());
 if(!photo.key)return;

 const cached=await photoCacheGet(photo.key).catch(()=>null);
 if(selectedPhoto!==photo || photoUploadBusy)return;
 if(cached)showPhoto(cached);
 try{
  const snapshot=await cloudDb.collection('appData').doc('photo-'+photo.key).get();
  if(selectedPhoto!==photo || photoUploadBusy)return;
  if(snapshot.exists){
   const image=snapshot.data().image;
   showPhoto(image);
   photoCachePut(photo.key,image).catch(()=>{});
  }else if(!cached){
   $('photoMessage').textContent='Фото пока не добавлено';
  }
 }catch{
  if(selectedPhoto===photo && !photoUploadBusy && !cached)$('photoMessage').textContent='Фото не удалось открыть. Проверьте подключение к интернету.';
 }
}

document.addEventListener('click',event=>{
 if(photoUploadBusy || !workflowPart)return;
 const choice=event.target.closest('[data-part-variant]');
 if(choice && workflowPart.hasSides){
  const side=choice.dataset.partVariant;
  if(side!==workflowVariant){
   workflowVariant=side;
   workflowStep=0;
   workflowMeasuredTools=new Set();
   renderWorkflow();
   $('workflowPartPhotos').querySelector('[aria-pressed="true"]')?.focus();
  }
  return;
 }
 const partButton=event.target.closest('[data-part-photo]');
 if(partButton){
  const {partPhoto:type,photoSide:side}=partButton.dataset;
  const title=[partPhotoTypes[type],variantLabel(workflowPart,side)].filter(Boolean).join(' · ');
  const key=`part-${workflowPart.id}-${side}-${type}`;
  openPhoto({title,key});
  return;
 }
 const button=event.target.closest('[data-photo-index]');
 if(!button || !workflowMachineId)return;
 const tool=toolList(activePart(workflowPart,workflowMachineId))[Number(button.dataset.photoIndex)];
 if(tool)openPhoto({title:'Фото инструмента',key:photoKey(tool),tool,partId:workflowPart.id,machineId:workflowMachineId});
});
$('closePhoto').onclick=()=>{
 selectedPhoto=null;
 $('photoModal').classList.add('hidden');
};
function photoDatabase(){return new Promise((resolve,reject)=>{const request=indexedDB.open('brigada-photos',1);request.onupgradeneeded=()=>request.result.createObjectStore('photos');request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});}
async function photoCacheGet(key){const db=await photoDatabase();return new Promise((resolve,reject)=>{const tx=db.transaction('photos');const request=tx.objectStore('photos').get(key);request.onsuccess=()=>{resolve(request.result);db.close();};request.onerror=()=>{reject(request.error);db.close();};});}
async function photoCachePut(key,image){const db=await photoDatabase();return new Promise((resolve,reject)=>{const tx=db.transaction('photos','readwrite');tx.objectStore('photos').put(image,key);tx.oncomplete=()=>{db.close();resolve();};tx.onerror=()=>{db.close();reject(tx.error);};});}
async function compressPhoto(file){
 if(!file.type.startsWith('image/')||file.size>20*1024*1024)throw new Error('Выберите изображение до 20 МБ');
 const bitmap=await createImageBitmap(file);const scale=Math.min(1,1000/Math.max(bitmap.width,bitmap.height));const canvas=document.createElement('canvas');canvas.width=Math.round(bitmap.width*scale);canvas.height=Math.round(bitmap.height*scale);canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close();
 let image;for(const quality of [.8,.65,.5,.35]){image=canvas.toDataURL('image/jpeg',quality);if(image.length<240000)return image;}throw new Error('Фото слишком сложное. Выберите более простой снимок.');
}
// Save the photo first, then attach its ID to the latest server-side part
// in a Firestore transaction. Never report success before both writes complete.
let photoUploadBusy=false;
$('takePhoto').addEventListener('click',()=>$('photoCamera').click());
$('choosePhoto').addEventListener('click',()=>$('photoUpload').click());
$('photoCamera').addEventListener('change',uploadPhoto);
$('photoUpload').addEventListener('change',uploadPhoto);

async function uploadPhoto(event){
 const file=event.target.files[0];
 const photo=selectedPhoto;
 if(!file||!photo||photoUploadBusy)return;
 event.target.value='';
 if(!canEditProduction()||!cloudReady||!navigator.onLine){toast('Загрузка доступна наладчику с интернетом');return;}
 const {tool,partId,machineId}=photo;
 const position=tool?.position;
 if(tool && !position){toast('Не удалось определить деталь или инструмент');return;}
 photoUploadBusy=true;
 $('takePhoto').disabled=true;
 $('choosePhoto').disabled=true;
 $('photoMessage').textContent='Сохраняем фотографию…';
 try{
  const image=await compressPhoto(file);
  // Use a fresh ID so a failed attachment never overwrites an existing photo.
  const key=tool ? crypto.randomUUID() : photo.key;
  const photoRef=cloudDb.collection('appData').doc('photo-'+key);
  await photoRef.set({image,updatedBy:cloudUser.email,createdAt:firebase.firestore.FieldValue.serverTimestamp()});
  if(!tool){
   partMediaStatus.set(key,true);
   if(selectedPhoto===photo)showPhoto(image);
   if(workflowPart)renderPartPhotoButtons(workflowPart);
   await photoCachePut(key,image).catch(()=>{});
   toast('Фото сохранено в общей базе');
   return;
  }
  // A transaction reads the newest production document and changes only this tool.
  await cloudDb.runTransaction(async transaction=>{
   const snapshot=await transaction.get(cloudDataRef);
   if(!snapshot.exists)throw new Error('Общая база не найдена');
   const parts=snapshot.data().parts;
   if(!Array.isArray(parts))throw new Error('Список деталей недоступен');
   const index=parts.findIndex(part=>part.id===partId);
   if(index<0)throw new Error('Деталь удалена или недоступна');
   const part=parts[index];
   const configs={...(part.machineConfigs||{})};
   const config=machineId==='unassigned' && !part.machineId ? {program:part.program||'',tools:part.tools||[],tool:part.tool||'',cell:part.cell||'',table1Fixture:part.table1Fixture||'',table2Fixture:part.table2Fixture||'',zero:part.zero||'',coordinates:part.coordinates||[]} : configs[machineId]|| (part.machineId===machineId ? {
    program:part.program||'',tools:part.tools||[],tool:part.tool||'',cell:part.cell||'',
    table1Fixture:part.table1Fixture||'',table2Fixture:part.table2Fixture||'',
    zero:part.zero||'',coordinates:part.coordinates||[]
   } : null);
   if(!config)throw new Error('Для добавления фото инструмента выберите станок в карточке детали. Если станок неизвестен, выберите «Станок не указан».');
   const tools=Array.isArray(config.tools)?config.tools:[];
   const toolIndex=tools.findIndex(tool=>normalizeToolPosition(tool.position||tool.magazineCell)===position);
   if(toolIndex<0)throw new Error('Инструмент изменён или удалён. Откройте деталь заново');
   const identity=toolPhotoIdentity(tools[toolIndex]);
   const attach=items=>Array.isArray(items)?items.map(tool=>toolPhotoIdentity(tool)===identity?{...tool,photoId:key}:tool):items;
   // Attach to every matching tool for this part, regardless of magazine cell.
   for(const [id,machineConfig] of Object.entries(configs)){
    configs[id]={...machineConfig,tools:attach(machineConfig.tools)};
   }
   if(machineId!=='unassigned')configs[machineId]={...config,tools:attach(tools)};
   const updatedPart={...part,machineConfigs:configs};
   if(Array.isArray(part.tools))updatedPart.tools=attach(part.tools);
   const updatedParts=[...parts];updatedParts[index]=updatedPart;
   transaction.update(cloudDataRef,{parts:updatedParts,updatedAt:firebase.firestore.FieldValue.serverTimestamp(),updatedBy:cloudUser.email});
  });
  // Update the current view immediately; the Firestore listener will also refresh it.
  const localPart=data.parts.find(part=>part.id===partId);
  if(localPart){
   const config=configFor(localPart,machineId);
   const identity=toolPhotoIdentity(tool);
   config.tools=toolList(config).map(tool=>toolPhotoIdentity(tool)===identity?{...tool,photoId:key}:tool);
   for(const [id,other] of Object.entries(localPart.machineConfigs||{}))localPart.machineConfigs[id]={...other,tools:Array.isArray(other.tools)?other.tools.map(tool=>toolPhotoIdentity(tool)===identity?{...tool,photoId:key}:tool):other.tools};
   if(Array.isArray(localPart.tools))localPart.tools=localPart.tools.map(tool=>toolPhotoIdentity(tool)===identity?{...tool,photoId:key}:tool);
   if(machineId!=='unassigned')saveMachineConfig(localPart,machineId,config);
   if(localPart.machineId===machineId)localPart.tools=config.tools;
  }
  if(workflowPart?.id===partId){
   const config=configFor(workflowPart,machineId);
   const identity=toolPhotoIdentity(tool);
   config.tools=toolList(config).map(tool=>toolPhotoIdentity(tool)===identity?{...tool,photoId:key}:tool);
   saveMachineConfig(workflowPart,machineId,config);
   if(workflowPart.machineId===machineId)workflowPart.tools=config.tools;
  }
  if(selectedPhoto===photo)showPhoto(image);
  if(workflowPart?.id===partId)renderWorkflow();
  try{await photoCachePut(key,image);}catch(error){console.warn('Photo cache unavailable',error);}
  toast('Фото сохранено в общей базе');
 }catch(error){
  console.error('Photo upload failed',error);
  if(selectedPhoto===photo)$('photoMessage').textContent='Не удалось сохранить фото: '+(error.message||'ошибка сети');
  toast('Фото не сохранено: '+(error.message||'проверьте интернет'));
 }finally{
  photoUploadBusy=false;
  $('takePhoto').disabled=false;
  $('choosePhoto').disabled=false;
 }
}
// Keep photo references when a setter edits the tool list.
const originalAddToolRow=addToolRow;
addToolRow=function(tool={}){originalAddToolRow(tool);$('toolRows').lastElementChild.dataset.photoId=tool.photoId||'';};
document.addEventListener('submit',event=>{if(event.target.id==='partForm'&&(!cloudReady||!navigator.onLine)){event.preventDefault();event.stopImmediatePropagation();toast('Редактирование доступно при подключении к интернету');}},true);
window.addEventListener('offline',()=>setConnection('Нет интернета · сохранённая база'));
window.addEventListener('online',()=>{if(cloudUser)loadCloudData().then(()=>{cacheIdentity(cloudUser);startLiveData();}).catch(()=>{});});
if('serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js').catch(()=>{});

document.querySelectorAll('.nav-item').forEach(button=>button.addEventListener('click',()=>{$('tasksView').classList.toggle('hidden',button.dataset.view!=='tasks');}));
// Block edits before legacy handlers mutate the in-memory cached data.
document.addEventListener('submit',event=>{
 if(event.target.id==='authForm')return;
 const allowed=event.target.id==='taskForm'?['setter','foreman'].includes(role):event.target.id==='defectForm'?true:event.target.id==='userForm'?canManageUsers():canEditProduction();
 if(!cloudReady||!navigator.onLine||!allowed){event.preventDefault();event.stopImmediatePropagation();toast(!allowed?'Недостаточно прав':'Для изменений подключитесь к интернету');}
},true);
document.addEventListener('click',event=>{
 const edit=event.target.closest('.delete-btn,.delete-machine-btn,.edit-btn,.edit-machine-btn,.remove-part-machine,#addPartBtn,#addMachineBtn,#resetData,.delete-defect-btn,.edit-defect-btn,.edit-tool-type-btn,.delete-tool-type-btn,.edit-user-btn,.delete-user-btn');
 if(edit&&(!cloudReady||!navigator.onLine)){event.preventDefault();event.stopImmediatePropagation();toast('Для изменений подключитесь к интернету');}
},true);

function taskAuthorName(task){
 const email=String(task.author||'').toLowerCase();
 const user=Object.values(data.users||{}).find(user=>String(user.email||`${user.code}@gezbrigada.local`).toLowerCase()===email);
 return user?.name?.trim() || task.authorName || (email===adminEmail?'Егор':email.endsWith('@gezbrigada.local')?'Сотрудник '+email.split('@')[0]:'Сотрудник');
}

function canEditProduction(){return ['setter','foreman'].includes(role);}
function canManageUsers(){return cloudUser?.email?.toLowerCase()===adminEmail||role==='foreman';}

function importCodeKey(value){return String(value||'').toUpperCase().replace(/[^A-ZА-ЯЁ0-9]/g,'');}
function importNameKey(value){return String(value||'').trim().toLocaleLowerCase('ru').replace(/\\s+/g,' ');}
function importTool(raw){
 const position=String(raw.tool_number||'').replace(/\D/g,'');
 const type=String(raw.type||'Другой инструмент').trim();
 const detail=[raw.thread,raw.diameter_mm!=null?'Ø'+raw.diameter_mm:null,raw.note].filter(Boolean).join(' · ')||type;
 return {position,magazineCell:'T'+position,type:type.charAt(0).toUpperCase()+type.slice(1),detail,photoId:null};
}
async function importNewPartsFile(file){
 if(!isDatabaseBackupAdmin()||!cloudReady||!navigator.onLine)throw new Error('Импорт доступен администратору при подключении к сети.');
 const source=JSON.parse(await file.text());
 if(!Array.isArray(source.parts)||!source.parts.length||source.parts.length>100||source.parts.some(p=>!Array.isArray(p.tools)||!Array.isArray(p.nicknames)))throw new Error('Неверный формат JSON для импорта.');
 const snapshot=await cloudDataRef.get({source:'server'});if(!snapshot.exists)throw new Error('База не найдена.');
 const production=snapshot.data(), machines=production.machines||[],existing=production.parts||[];
 const groups=new Map();
 for(const entry of source.parts){
  const code=String(entry.code||'').trim(),name=String(entry.nicknames.find(Boolean)||code||'Без названия').trim();
  const key=code?'code:'+importCodeKey(code):'name:'+importNameKey(name);
  if(!groups.has(key))groups.set(key,[]);
  groups.get(key).push({...entry,_name:name,_code:code});
 }
 const additions=[];const skipped=[];const stamp=Date.now();
 for(const [key,entries] of groups){
  const first=entries[0], code=first._code,name=first._name;
  if(existing.some(p=>code&&importCodeKey(p.code)===importCodeKey(code)||!code&&importNameKey(p.name)===importNameKey(name))){skipped.push(name);continue;}
  const configs={};let mainMachineId='';
  for(const entry of entries){
   const number=Number(entry.machine);
   const machine=Number.isInteger(number)&&number>0?machines.find(m=>Number(String(m.number).replace(/\D/g,''))===number):null;
   if(machine){
    const tools=entry.tools.map(importTool);
    const tool=tools.map(t=>t.position+' - '+t.type+' ('+t.detail+')').join('\n');
    configs[machine.id]={tools,tool,cell:tools.map(t=>t.magazineCell).join('–'),program:entry._code,table1Fixture:'',table2Fixture:'',zero:'G54 · X0.000 Y0.000 Z0.000',coordinates:blankCoordinates.map(c=>({...c}))};
    if(!mainMachineId)mainMachineId=machine.id;
   }
  }
  const base=mainMachineId?configs[mainMachineId]:null;
  additions.push({id:'import-'+stamp+'-'+additions.length,name,code,machineId:mainMachineId,machineConfigs:configs,tools:base?.tools||first.tools.map(importTool),tool:base?.tool||'',cell:base?.cell||'',program:base?.program||'',table1Fixture:'',table2Fixture:'',excludedMachineIds:[],isNew:true,importedAt:new Date().toISOString(),importSource:'tooling-json'});
 }
 if(!additions.length)throw new Error('Новых деталей не найдено. Все записи уже присутствуют в базе.');
 const ok=confirm('Добавить '+additions.length+' новых деталей? Пропущено совпадений: '+skipped.length+'. Существующие детали не изменятся.');if(!ok)return;
 const backup=await readDatabaseBackup();saveBackupFile(backup);
 await cloudDb.runTransaction(async tx=>{
  const snap=await tx.get(cloudDataRef);if(!snap.exists)throw new Error('База не найдена.');
  const current=snap.data().parts||[];
  const toAdd=additions.filter(p=>!current.some(old=>p.code&&importCodeKey(old.code)===importCodeKey(p.code)||!p.code&&importNameKey(old.name)===importNameKey(p.name)));
  if(!toAdd.length)throw new Error('Все детали уже импортированы.');
  tx.update(cloudDataRef,{parts:[...current,...toAdd],updatedAt:firebase.firestore.FieldValue.serverTimestamp()});
 });
 toast('Импорт выполнен. Новые детали помечены «НОВОЕ».');
}
function isDatabaseBackupAdmin(){return Boolean(cloudUser?.email)&&cloudUser.email.toLowerCase()===adminEmail.toLowerCase();}
function setBackupBusy(busy){for(const id of ['downloadDatabaseBackup','restoreDatabaseBackup']){const el=$(id);if(el)el.disabled=busy;}}
async function readDatabaseBackup(){
 if(!isDatabaseBackupAdmin())throw new Error('Резервное копирование доступно только администратору.');
 if(!navigator.onLine)throw new Error('Нужно подключение к интернету.');
 const production=await cloudDataRef.get({source:'server'});
 if(!production.exists)throw new Error('Рабочая база не найдена.');
 const photos=await cloudDb.collection('appData').orderBy(firebase.firestore.FieldPath.documentId()).startAt('photo-').endAt('photo-\\uf8ff'.replace('\\uf8ff','\uf8ff')).get({source:'server'});
 const tasks=await extraRef.get({source:'server'});
 return {format:'gezbrigaday-backup',version:1,createdAt:new Date().toISOString(),projectId:firebaseConfig.projectId,production:production.data(),photos:photos.docs.map(doc=>({id:doc.id,data:doc.data()})),tasks:tasks.exists?tasks.data():null};
}
function saveBackupFile(backup){
 const blob=new Blob([JSON.stringify(backup,null,2)],{type:'application/json'});
 const url=URL.createObjectURL(blob);const link=document.createElement('a');
 link.href=url;link.download='brigada-backup-'+new Date().toISOString().replace(/[:.]/g,'-')+'.json';
 document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
}
$('downloadDatabaseBackup')?.addEventListener('click',async()=>{
 setBackupBusy(true);
 try{const backup=await readDatabaseBackup();saveBackupFile(backup);toast('Резервная копия скачана. Сохраните файл в надёжном месте.');}
 catch(error){alert('Не удалось создать копию: '+(error.message||error));}
 finally{setBackupBusy(false);}
});
$('restoreDatabaseBackup')?.addEventListener('click',()=>{if(isDatabaseBackupAdmin())$('databaseBackupFile')?.click();});
$('databaseBackupFile')?.addEventListener('change',async event=>{
 const input=event.target;const file=input.files?.[0];input.value='';if(!file||!isDatabaseBackupAdmin())return;
 setBackupBusy(true);
 try{
  const backup=JSON.parse(await file.text());
  if(backup.format!=='gezbrigaday-backup'||backup.version!==1||backup.projectId!==firebaseConfig.projectId||
    !backup.production||!Array.isArray(backup.production.parts)||!Array.isArray(backup.production.machines)||
    !Array.isArray(backup.production.toolTypes)||!Array.isArray(backup.production.defectRecords)||
    !Array.isArray(backup.photos)||backup.photos.some(p=>!/^photo-[A-Za-z0-9_-]+$/.test(p.id)||!p.data||typeof p.data!=='object'))
    throw new Error('Неверный формат резервной копии.');
  const confirmation=prompt('ВНИМАНИЕ: восстановление заменит текущие детали, станки и инструменты. Фотографии из копии будут восстановлены. Введите ВОССТАНОВИТЬ для продолжения:');
  if(confirmation!=='ВОССТАНОВИТЬ')return;
  // Save the current server state locally before changing anything.
  const safety=await readDatabaseBackup();saveBackupFile(safety);
  // Restore photo documents first so references in the restored production data resolve.
  for(let i=0;i<backup.photos.length;i+=350){
   const batch=cloudDb.batch();
   backup.photos.slice(i,i+350).forEach(p=>batch.set(cloudDb.collection('appData').doc(p.id),p.data));
   await batch.commit();
  }
  await cloudDataRef.set(backup.production);
  if(backup.tasks)await extraRef.set(backup.tasks);
  alert('База восстановлена. Перед восстановлением скачана дополнительная копия прежнего состояния.');
 }catch(error){alert('Восстановление не завершено: '+(error.message||error));}
 finally{setBackupBusy(false);}
});


function updatePageHeading(){
 const view=document.querySelector('.nav-item.active')?.dataset.view||'parts';
 const headings={parts:['Детали','Всё, что нужно для запуска станка, в одном месте.'],tasks:['Задания','План работы и задания по станкам.'],machines:['Станки','Станки и рабочие ячейки цеха.'],statistics:['Статистика','Текущее состояние производственной базы.'],defects:['Брак','Учёт брака по деталям и датам.'],admin:['Пользователи и инструменты','Сотрудники, права доступа и типы инструмента.']};
 const [title,subtitle]=headings[view]||headings.parts;
 document.querySelector('.page-heading h1').textContent=title;
 document.querySelector('.page-heading .subtitle').textContent=subtitle;
 $('addPartBtn').classList.toggle('hidden',view!=='parts'||!canEditProduction());
}
document.querySelectorAll('.nav-item').forEach(button=>button.addEventListener('click',updatePageHeading));
updatePageHeading();

$('importNewPartsButton')?.addEventListener('click',()=>{if(isDatabaseBackupAdmin())$('importNewPartsFile').click();});
$('importNewPartsFile')?.addEventListener('change',async e=>{const file=e.target.files?.[0];e.target.value='';if(!file)return;try{await importNewPartsFile(file);}catch(error){alert('Импорт не выполнен: '+error.message);}});
