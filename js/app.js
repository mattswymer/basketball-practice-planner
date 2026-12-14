import {
 state,SKILLS,uid,clone,esc,localDate,loadApp,save,remember,undo,activeTeam,activePlan,plansForTeam,setCloudSaveHandler,getAppData,
 setActiveTeam,setActivePlan,getBankDrill,findPlanDrill,locatePlanDrill,flattenDrills,copyDrill,normalizeDrill,timeWindow
} from "./core/store.js";
import {
 renderApp,renderBankPicker,renderOnePlan,renderOneTeam,renderEquipment,renderPracticeBankPanel,renderEditorTags,
 renderEditorEquipment,renderEditorSteps,renderStationEditor,renderGroupBoard,renderSkillManager
} from "./ui/render.js";
import {exportPracticePDF,exportBackup,exportDrillLibrary,importBackup} from "./services/export.js";
import { Capacitor } from "@capacitor/core";
import { App } from "@capacitor/app";
import { isNativeApp } from "./services/platform.js";
import { Haptics, ImpactStyle } from "@capacitor/haptics";
import * as practice from "./features/practice.js";
import * as teams from "./features/teams.js";
import * as grouping from "./features/groups.js";
import {skills} from "./features/skills.js";
const $=id=>document.getElementById(id);
const show=id=>{const dialog=$(id);if(dialog&&!dialog.open)dialog.showModal();};
const close=id=>{const dialog=$(id);if(dialog?.open)dialog.close();};
let editing=null,pendingStationId=null,stationDraft=null,stationEditingId=null,drag=null,groupDrag=null,toastTimer=null,wakeLock=null,pendingLiveStart=false,skillDropdownBackdropDismiss=false;
function toast(message,undoable=false){
 $("toast-message").textContent=message;$("toast-undo").hidden=!undoable;$("toast").classList.add("show");
 clearTimeout(toastTimer);toastTimer=setTimeout(()=>$("toast").classList.remove("show"),undoable?12000:4200);
}
function persist(){save();}
function openPlan(id){setActivePlan(id);state.planDetailOpen=true;state.view="plans";renderApp();}
function createPlan(){
 const team=activeTeam();if(!team)return;
 const plan=practicePlanObject(team.id);
 state.plansByTeam[team.id].unshift(plan);setActivePlan(plan.id);
 state.planDetailOpen=true;state.view="plans";persist();renderApp();
 $("plan-name").focus();$("plan-name").select();
}
let pendingExitView=null,pendingExitTeamId=null;
function openDuplicate(){const source=activePlan();if(!source)return;const select=$("duplicate-team-select");select.innerHTML=state.teams.map(t=>`<option value="${esc(t.id)}" ${t.id===source.teamId?"selected":""}>${esc(t.name)}</option>`).join("");show("duplicate-sheet");}
function duplicatePractice(targetTeamId){const source=activePlan();if(!source||!targetTeamId)return;const copy=clone(source),sameTeam=targetTeamId===source.teamId;copy.id=uid("plan");copy.teamId=targetTeamId;copy.name="Copy of "+source.name;copy.createdAt=new Date().toISOString();copy.equipmentChecked={};for(const block of copy.blocks){block.id=uid(block.kind==="station"?"rotation":"drill");if(block.kind==="station"){for(const station of block.stations||[]){station.id=uid("station");for(const drill of station.drills||[]){drill.id=uid("drill");for(const group of drill.grouping?.groups||[]){group.id=uid("group");if(!sameTeam)group.playerIds=[];}}}}else{block.id=uid("drill");for(const group of block.grouping?.groups||[]){group.id=uid("group");if(!sameTeam)group.playerIds=[];}}}remember();state.plansByTeam[targetTeamId]||=[];state.plansByTeam[targetTeamId].unshift(copy);setActiveTeam(targetTeamId);setActivePlan(copy.id);state.selectedTeamId=targetTeamId;state.statsTeamId=targetTeamId;state.planDetailOpen=true;state.view="plans";close("duplicate-sheet");persist();renderApp();toast("Practice duplicated to "+(state.teams.find(t=>t.id===targetTeamId)?.name||"team")+".");}
function practicePlanObject(teamId){
 return {id:uid("plan"),teamId,name:"Practice · "+localDate(),date:localDate(),start:"18:00",end:"19:30",blocks:[],equipmentChecked:{},createdAt:new Date().toISOString()};
}
function deletePlan(id){
 const list=plansForTeam(),index=list.findIndex(p=>p.id===id);if(index<0)return;
 remember();const [removed]=list.splice(index,1);
 if(!list.length)list.push(practicePlanObject(state.activeTeamId));
 if(state.activePlanId===id){setActivePlan(list[Math.min(index,list.length-1)].id);state.planDetailOpen=false;}
 if(state.live.planId===id)endLiveSession(false);
 persist();renderApp();toast(removed.name+" deleted.",true);
}
function switchTeam(id){
 if(state.live.active){pendingExitView="switch-team";pendingExitTeamId=id;show("exit-live-sheet");return;}
 setActiveTeam(id);state.selectedTeamId=id;state.statsTeamId=id;state.planDetailOpen=false;renderApp();
}
function changeView(view){if(state.live.active&&view!=="plans"){pendingExitView=view;pendingExitTeamId=null;show("exit-live-sheet");return;}state.view=view;if(view==="plans")state.planDetailOpen=false;if(view==="teams"&&!state.selectedTeamId)state.selectedTeamId=state.activeTeamId;if(view==="stats")state.statsTeamId||=state.activeTeamId;renderApp();}
function openBank(stationId=null){
 if(!activePlan())return toast("Create a practice plan first.");
 pendingStationId=stationId;$("bank-search").value="";$("bank-tag-options").querySelectorAll("input").forEach(x=>x.checked=false);$("bank-sort").value="name";renderBankPicker();show("bank-sheet");
}
function openDrillEditor(type,id=null){
 const plan=activePlan();
 const item=type==="new"||type==="new-from-bank"?{id:uid("drill"),name:"",minutes:10,tags:[],equipment:[],steps:[],notes:"",source:"custom",grouping:{groups:[]}}:
  type==="bank"?getBankDrill(id):findPlanDrill(plan,id);
 if(!item)return;
 editing={type,id:item.id,bankId:item.bankId||null};
 $("drill-sheet-title").textContent=type==="new"||type==="new-from-bank"?"New drill":type==="bank"?"Edit bank drill":"Edit drill";
 $("drill-sheet-eyebrow").textContent=type==="bank"?"DRILL BANK":type==="plan"?"PRACTICE DRILL":"NEW DRILL";
 $("edit-name").value=item.name||"";$("edit-minutes").value=item.minutes||10;$("edit-notes").value=item.notes||"";
 renderEditorTags(item.tags||[]);renderEditorEquipment(clone(item.equipment||[]));renderEditorSteps(clone(item.steps||[]));
 $("delete-drill").hidden=type==="new"||type==="new-from-bank";$("delete-drill").textContent=type==="bank"?"Delete from bank":"Remove from plan";
 $("save-bank-row").hidden=type!=="plan";$("save-to-bank").textContent=item.bankId&&getBankDrill(item.bankId)?"Update Drill Bank Entry":"Save to Drill Bank";$("save-bank-note").textContent=item.bankId?"This scheduled drill is linked to a bank entry.":"This scheduled drill is not linked to a bank entry.";
 show("drill-sheet");
}
function editorEquipment(includeBlank=false){
 const rows=[...$("edit-equipment-rows").querySelectorAll(".edit-equipment-row")];
 const result=rows.map(row=>({
  name:row.querySelector('[data-eq-field="name"]').value.trim(),
  quantity:Math.max(1,Math.min(999,Math.round(Number(row.querySelector('[data-eq-field="quantity"]').value)||1))),
  perPlayer:row.querySelector('[data-eq-field="perPlayer"]').checked
 }));
 return includeBlank?result:result.filter(x=>x.name);
}
function editorSteps(includeBlank=false){
 const result=[...$("edit-steps").querySelectorAll("[data-step-index]")].map(el=>el.value.trim());
 return includeBlank?result:result.filter(Boolean);
}
function editorData(){return {name:$("edit-name").value.trim(),minutes:Math.max(1,Math.min(240,Math.round(Number($("edit-minutes").value)||10))),tags:[...$("edit-tags").querySelectorAll("input:checked")].map(el=>el.value),equipment:editorEquipment(),steps:editorSteps(),notes:$("edit-notes").value.trim()};}
function saveDrill(event){
 event.preventDefault();if(!editing)return;const data=editorData();if(!data.name){$("edit-name").focus();return;}remember();
 if(editing.type==="new"||editing.type==="new-from-bank"){const item={...data,id:editing.id,kind:"drill",source:"custom",grouping:{groups:[]}};state.drillBank.unshift(item);if(editing.type==="new-from-bank")practice.addScheduledDrill(copyDrill(item),activePlan(),pendingStationId);}
 else if(editing.type==="bank"){const item=getBankDrill(editing.id);if(item)Object.assign(item,data);}
 else {const item=findPlanDrill(activePlan(),editing.id);if(item){Object.assign(item,data);practice.ensureStationFits(activePlan());}}
 persist();close("drill-sheet");editing=null;renderApp();toast("Drill saved.");
}
function saveToBank(){
 if(!editing||editing.type!=="plan")return;const data=editorData();if(!data.name){$("edit-name").focus();return;}const scheduled=findPlanDrill(activePlan(),editing.id);if(!scheduled)return;
 const linked=scheduled.bankId&&getBankDrill(scheduled.bankId);if(linked&&!window.confirm("Replace the existing drill bank entry with these edits?"))return;
 remember();Object.assign(scheduled,data);practice.ensureStationFits(activePlan());
 if(linked){Object.assign(linked,data);toast("Scheduled drill and bank entry updated.");}
 else{const bank={...data,id:uid("drill"),kind:"drill",source:"custom",grouping:{groups:[]}};state.drillBank.unshift(bank);scheduled.bankId=bank.id;toast("Drill saved to bank.");}
 persist();$("save-to-bank").textContent="Update Drill Bank Entry";$("save-bank-note").textContent="This scheduled drill is linked to a bank entry.";renderApp();
}
function deleteEditorDrill(){
 if(!editing)return;
 if(editing.type==="bank"){
  const item=getBankDrill(editing.id);if(!item)return;remember();state.drillBank=state.drillBank.filter(d=>d.id!==item.id);
  persist();close("drill-sheet");editing=null;renderApp();toast("Drill deleted.",true);
 }else if(editing.type==="plan"){
  const id=editing.id;close("drill-sheet");editing=null;removePlanDrill(id);
 }
}
function removePlanDrill(id){
 const found=locatePlanDrill(activePlan(),id);if(!found)return;practice.removeScheduledDrill(id);const plan=activePlan();
 if(found.stationId){const rotation=plan.blocks.find(b=>b.kind==="station"&&b.stations.some(s=>s.id===found.stationId));if(rotation&&rotation.stations.every(s=>!s.drills.length))plan.blocks=plan.blocks.filter(b=>b.id!==rotation.id);}
 if(state.live.active){practice.refreshLive(plan);if(!state.live.active)releaseWakeLock();}
 persist();renderApp();toast("Drill removed.",true);
}
function addBankDrill(id){
 const bank=getBankDrill(id);if(!bank)return;
 practice.addScheduledDrill(copyDrill(bank),activePlan(),pendingStationId);
 pendingStationId=null;close("bank-sheet");renderApp();toast("Added "+bank.name+".");
}
function openStation(id=null){
 const plan=activePlan();if(!plan)return toast("Create a practice plan first.");
 const existing=id?plan.blocks.find(b=>b.id===id&&b.kind==="station"):null;
 stationEditingId=existing?.id||null;
 stationDraft=existing?clone(existing):practice.createStation();
 $("delete-station").hidden=!existing;renderStationEditor(stationDraft);show("station-sheet");
}
function captureLaneNames(){if(!stationDraft)return;stationDraft.stations.forEach(station=>{const el=$("station-lanes-editor").querySelector('[data-station-name="'+station.id+'"]');if(el)station.name=el.value.trim()||station.name;});}
function addLane(){if(!stationDraft)return;captureLaneNames();stationDraft.stations.push({id:uid("station"),name:"Station "+(stationDraft.stations.length+1),drills:[]});renderStationEditor(stationDraft);}
function removeLane(id){if(!stationDraft||stationDraft.stations.length<=1)return toast("A rotation needs at least one station.");captureLaneNames();const station=stationDraft.stations.find(s=>s.id===id);if(station?.drills.length)return toast("Move the drills out of this station first.");stationDraft.stations=stationDraft.stations.filter(s=>s.id!==id);renderStationEditor(stationDraft);}
function removeStationFromPlan(rotationId,stationId){const rotation=activePlan()?.blocks.find(b=>b.id===rotationId&&b.kind==="station");if(!rotation||rotation.stations.length<=1)return toast("A rotation needs at least one station.");const station=rotation.stations.find(s=>s.id===stationId);if(station?.drills.length)return toast("Move the drills out of this station first.");remember();rotation.stations=rotation.stations.filter(s=>s.id!==stationId);practice.refreshLive(activePlan());persist();renderApp();toast("Station removed.");}
function saveStation(event){
 event.preventDefault();if(!stationDraft)return;
 captureLaneNames();stationDraft.name=$("station-name").value.trim()||"Station rotation";
 const requested=Math.max(1,Math.min(240,Math.round(Number($("station-minutes").value)||15)));
 stationDraft.minutes=practice.fitStationLanes(stationDraft,requested);
 const plan=activePlan();if(!plan)return;remember();
 const index=plan.blocks.findIndex(b=>b.id===stationEditingId);
 if(index>=0)plan.blocks[index]=stationDraft;else plan.blocks.push(stationDraft);practice.refreshLive(plan,false);
 persist();close("station-sheet");stationDraft=null;stationEditingId=null;renderApp();toast("Station saved.");
}
function deleteStation(){
 if(!stationEditingId)return;
 const id=stationEditingId;close("station-sheet");stationDraft=null;stationEditingId=null;
 practice.removeScheduledBlock(id);renderApp();toast("Station removed.",true);
}
function removeBlock(id){practice.removeScheduledBlock(id);renderApp();toast("Removed from practice.",true);}
function moveDrill(id,stationId,beforeId){if(practice.moveScheduledDrill(id,stationId,beforeId)){renderApp();toast("Drill moved.");}}
function moveToMainPlan(id){const found=locatePlanDrill(activePlan(),id);if(!found?.stationId)return;practice.moveScheduledDrill(id,null,null);renderApp();}
function fitCurrentPlan(){
 const result=practice.fitPractice();
 if(!result.ok)return toast(result.reason==="empty"?"Add some drills first.":result.reason==="invalid-window"?"End time must be later than start time.":"The practice window is too short. Reduce the number of drills or extend the end time.");
 renderApp();toast("Schedule adjusted to "+result.total+" minutes.");
}
function startLive(){
 const plan=activePlan();if(!plan?.blocks.length)return toast("Add a drill or station first.");
 beginLive();
}
function beginLive(){
 const result=practice.startLive();if(!result.ok)return toast("Add a drill or station first.");
 state.planDetailOpen=true;state.view="plans";renderApp();requestWakeLock();
 const drillId=result.drillIds?.[0];
 if(drillId)setTimeout(()=>document.querySelector('[data-drill-card="'+drillId+'"]')?.scrollIntoView({block:"center",behavior:"smooth"}),40);
 toast("Practice is live.");
}
function requestWakeLock(){
 if(!("wakeLock" in navigator))return;
 navigator.wakeLock.request("screen").then(lock=>{wakeLock=lock;lock.addEventListener("release",()=>wakeLock=null);}).catch(()=>{});
}
async function releaseWakeLock(){try{await wakeLock?.release();}catch{}wakeLock=null;}
function endLiveSession(showToast=true){practice.stopLive();releaseWakeLock();renderApp();if(showToast)toast("Practice ended.");}
function advanceLive(){
 const outcome=practice.advanceLive();
 if(!outcome.ok)return;
 if(isNativeApp())Haptics.impact({style:ImpactStyle.Light}).catch(()=>navigator.vibrate?.(12));
 if(outcome.finished){releaseWakeLock();renderApp();toast("Practice finished.");return;}
 renderOnePlan();
 const nextId=outcome.next.activeDrillIds?.[0];if(nextId)document.querySelector('[data-drill-card="'+nextId+'"]')?.scrollIntoView({block:"center",behavior:"smooth"});
}
function previousLive(){if(practice.moveLive(-1)){if(isNativeApp())Haptics.impact({style:ImpactStyle.Light}).catch(()=>navigator.vibrate?.(12));renderOnePlan();const drillId=state.live.currentDrillIds?.[0];if(drillId)document.querySelector('[data-drill-card="'+drillId+'"]')?.scrollIntoView({block:"center",behavior:"smooth"});}}
function openGroups(drillId){
 if(!grouping.openDrillGroups(drillId))return;
 renderGroupBoard();show("group-sheet");
}
function updateGroups(){renderGroupBoard();persist();}
function groupPointerDown(event){
 const handle=event.target.closest("[data-group-player]");if(!handle)return;
 const drillId=state.groupingDrillId,playerId=handle.dataset.groupPlayer;
 groupDrag={drillId,playerId,startX:event.clientX,startY:event.clientY,active:false,timer:setTimeout(()=>{
  if(!groupDrag)return;groupDrag.active=true;handle.classList.add("dragging");navigator.vibrate?.(12);
 },230)};
}
function groupPointerMove(event){
 if(!groupDrag)return;
 if(!groupDrag.active){
  if(Math.abs(event.clientX-groupDrag.startX)>12||Math.abs(event.clientY-groupDrag.startY)>12){clearTimeout(groupDrag.timer);groupDrag=null;}
  return;
 }
 event.preventDefault();document.querySelectorAll(".drill-group.drop-target").forEach(el=>el.classList.remove("drop-target"));
 const target=document.elementFromPoint(event.clientX,event.clientY)?.closest("[data-group-target]");
 if(target){target.classList.add("drop-target");groupDrag.target=target;}else groupDrag.target=null;
}
function groupPointerUp(event){
 if(!groupDrag)return;
 const drag=groupDrag;clearTimeout(drag.timer);groupDrag=null;
 document.querySelectorAll(".group-player.dragging,.drill-group.drop-target").forEach(el=>el.classList.remove("dragging","drop-target"));
 if(!drag.active||!drag.target)return;
 const row=drag.target.matches("[data-group-player]")?drag.target:drag.target.closest("[data-group-player]");
 const targetRow=event.target.closest?.("[data-group-player]")||row;
 const targetGroup=targetRow?.closest("[data-group-target]")||drag.target.closest("[data-group-target]");
 if(!targetGroup)return;
 const groupId=targetGroup.dataset.groupTarget||null;
 const targetPlayer=targetRow?.dataset.groupPlayer&&targetRow.dataset.groupPlayer!==drag.playerId?targetRow.dataset.groupPlayer:null;
 grouping.assignPlayer(drag.drillId,drag.playerId,groupId,targetPlayer);renderGroupBoard();persist();
}
function addGroup(){
 grouping.addDrillGroup();renderGroupBoard();persist();
}
function randomizeGroups(){
 if(!grouping.randomizeDrillGroups())return toast("Add players to the team first.");
 renderGroupBoard();persist();toast("Players randomized.");
}
function renameGroup(id,name){grouping.renameDrillGroup(id,name);persist();}
function deleteGroup(id){grouping.deleteDrillGroup(id);renderGroupBoard();persist();}
function openSkills(){renderSkillManager();show("skill-sheet");}
function addSkillFromInput(){
 const name=$("new-skill-name").value.trim();if(!name)return;
 if(!skills.add(name))return toast("That skill already exists.");
 $("new-skill-name").value="";renderSkillManager();renderApp();persist();
}
function saveSkill(oldName){
 const name=$("skill-list").querySelector('[data-skill-name="'+CSS.escape(oldName)+'"]').value.trim();
 const color=$("skill-list").querySelector('[data-skill-color="'+CSS.escape(oldName)+'"]').value;
 if(!skills.rename(oldName,name,color))return toast("That skill name is unavailable.");
 renderSkillManager();renderApp();persist();toast("Skill updated.");
}
function removeSkill(name){
 if(!skills.remove(name))return;
 renderSkillManager();renderApp();persist();toast("Skill deleted.",true);
}
function addTeamDialog(){
 state.editingTeamId=null;$("new-team-name").value="";$("team-sheet-title").textContent="New team";
 $("team-form-submit").textContent="Create";show("team-sheet");
}
function renameTeamDialog(){
 const team=state.teams.find(t=>t.id===state.selectedTeamId);if(!team)return;
 state.editingTeamId=team.id;$("new-team-name").value=team.name;
 $("team-sheet-title").textContent="Rename team";$("team-form-submit").textContent="Save";show("team-sheet");
}
function submitTeam(event){
 event.preventDefault();const name=$("new-team-name").value.trim(),edit=state.editingTeamId;
 if(edit){if(!teams.renameTeam(edit,name))return toast("Team name is unavailable.");state.editingTeamId=null;close("team-sheet");renderApp();toast("Team renamed.");}
 else{const wasLive=state.live.active;if(!teams.addTeam(name))return toast("Enter a unique team name.");if(wasLive)releaseWakeLock();state.selectedTeamId=state.activeTeamId;close("team-sheet");renderApp();toast("Team created.");}
}
function deleteTeam(id=state.selectedTeamId){
 if(state.teams.length<=1)return toast("At least one team must remain.");
 const team=state.teams.find(t=>t.id===id);if(!team)return;
 const planCount=(state.plansByTeam[team.id]||[]).length;
 if(!window.confirm("Delete "+team.name+" and its "+planCount+" practice plan"+(planCount===1?"":"s")+"? You can use Undo afterward or restore a backup."))return;
 const wasActive=team.id===state.activeTeamId;
 if(!teams.deleteTeam(id))return;
 if(wasActive)releaseWakeLock();
 state.selectedTeamId=state.activeTeamId;state.statsTeamId=state.activeTeamId;
 persist();renderApp();toast(team.name+" deleted.",true);
}
function addPlayer(){
 const name=$("new-player-name").value.trim();if(!name)return $("new-player-name").focus();
 const player=teams.addPlayer(state.selectedTeamId,name);if(!player)return toast("Enter a unique player name.");
 $("new-player-name").value="";renderOneTeam();$("new-player-name").focus();
}
function renamePlayer(id,name){
 if(!teams.renamePlayer(state.selectedTeamId,id,name))return;
 persist();
}
function deletePlayer(id){
 const player=state.teams.find(t=>t.id===state.selectedTeamId)?.players.find(p=>p.id===id);
 if(!player)return;
 teams.deletePlayer(state.selectedTeamId,id);renderOneTeam();toast(player.name+" removed.",true);
}
function openEquipment(){pendingLiveStart=false;$("equipment-done").textContent="Done";renderEquipment();show("equipment-sheet");}
function checkEquipment(key,value){
 const plan=activePlan();if(!plan)return;
 plan.equipmentChecked[key]=value;persist();
 document.querySelector('[data-equipment-checked="'+CSS.escape(key)+'"]')?.closest(".equipment-check-row")?.classList.toggle("is-checked",value);
}
function updatePlan(field,value){
 const plan=activePlan();if(!plan||plan[field]===value)return;
 if((field==="start"||field==="end")&&timeWindow({...plan,[field]:value})<=0){toast("End time must be later than start time.");renderOnePlan();return;}
 remember();plan[field]=value;persist();renderOnePlan();
}
function backupRestore(event){
 const file=event.target.files?.[0];if(!file)return;
 if(!window.confirm("Restore this backup? It will replace the cloud-synced planner data on this account and its devices.")){event.target.value="";return;}
 importBackup(file).then(()=>{loadApp();save();renderApp();close("backup-sheet");toast("Backup restored. Syncing to your cloud account…");}).catch(error=>toast(error.message||"Could not restore backup.")).finally(()=>event.target.value="");
}
function handleClick(event){
 const target=event.target;
 const closeButton=target.closest("[data-close]");if(closeButton){close(closeButton.dataset.close);return;}
 const nav=target.closest("[data-view]");if(nav){changeView(nav.dataset.view);return;}
 const planCard=target.closest("[data-open-plan]");if(planCard&&!target.closest("[data-delete-plan]")){openPlan(planCard.dataset.openPlan);return;}
 const deletePlanButton=target.closest("[data-delete-plan]");if(deletePlanButton){deletePlan(deletePlanButton.dataset.deletePlan);return;}
 const teamChip=target.closest("[data-select-team]");if(teamChip){state.selectedTeamId=teamChip.dataset.selectTeam;renderOneTeam();return;}
 const deleteTeamButton=target.closest("[data-delete-team-id]");if(deleteTeamButton){deleteTeam(deleteTeamButton.dataset.deleteTeamId);return;}
 const playerDelete=target.closest("[data-delete-player]");if(playerDelete){deletePlayer(playerDelete.dataset.deletePlayer);return;}
 const editPlan=target.closest("[data-edit-plan-drill]");if(editPlan){openDrillEditor("plan",editPlan.dataset.editPlanDrill);return;}
 const editBank=target.closest("[data-edit-bank-drill]");if(editBank){openDrillEditor("bank",editBank.dataset.editBankDrill);return;}
 const addBank=target.closest("[data-add-bank-drill]");if(addBank){addBankDrill(addBank.dataset.addBankDrill);return;}
 const appendBank=target.closest("[data-append-bank-drill]");if(appendBank){pendingStationId=null;addBankDrill(appendBank.dataset.appendBankDrill);return;}
 const addStationDrill=target.closest("[data-add-to-station]");if(addStationDrill){openBank(addStationDrill.dataset.addToStation);return;}
 const editStation=target.closest("[data-edit-station]");if(editStation){openStation(editStation.dataset.editStation);return;}
 const addLaneInline=target.closest("[data-add-lane-inline]");if(addLaneInline){openStation(addLaneInline.dataset.addLaneInline);return;}
 const deleteLane=target.closest("[data-remove-lane]");if(deleteLane){removeLane(deleteLane.dataset.removeLane);return;}
 const deleteStation=target.closest("[data-remove-station]");if(deleteStation){removeStationFromPlan(deleteStation.dataset.removeStation,deleteStation.dataset.stationId);return;}

 const removeDrill=target.closest("[data-remove-drill]");if(removeDrill){removePlanDrill(removeDrill.dataset.removeDrill);return;}
 const moveToRoot=target.closest("[data-move-to-plan]");if(moveToRoot){moveToMainPlan(moveToRoot.dataset.moveToPlan);return;}
 const deleteBlock=target.closest("[data-delete-block]");if(deleteBlock){removeBlock(deleteBlock.dataset.deleteBlock);return;}
 const openGroup=target.closest("[data-open-drill-groups]");if(openGroup){openGroups(openGroup.dataset.openDrillGroups);return;}
 const addGroupButton=target.closest("#add-drill-group");if(addGroupButton){addGroup();return;}
 const randomizeButton=target.closest("#randomize-drill-groups");if(randomizeButton){randomizeGroups();return;}
 const deleteGroupButton=target.closest("[data-delete-drill-group]");if(deleteGroupButton){deleteGroup(deleteGroupButton.dataset.deleteDrillGroup);return;}
 const deleteSkillButton=target.closest("[data-delete-skill]");if(deleteSkillButton){removeSkill(deleteSkillButton.dataset.deleteSkill);return;}
}
function activatePlanDrag(event){
 if(!drag||drag.active)return;
 clearTimeout(drag.timer);
 drag.active=true;
 const handle=drag.handle;
 handle.classList.add("dragging");
 document.body.classList.add("dragging-active");
 navigator.vibrate?.(12);
 const source=handle.closest("[data-drill-card],[data-block-id],[data-station-id],[data-library-card]")||handle;
 const rect=source.getBoundingClientRect();
 const ghost=source.cloneNode(true);
 ghost.classList.add("drag-ghost");
 ghost.style.pointerEvents="none";
 ghost.style.width=rect.width+"px";
 ghost.style.left=rect.left+"px";
 ghost.style.top=rect.top+"px";
 document.body.appendChild(ghost);
 drag.ghost=ghost;
 drag.ghostX=event.clientX-rect.left;
 drag.ghostY=event.clientY-rect.top;
}
function beginPlanDrag(event){
 const handle=event.target.closest('[data-drag-kind="block"],[data-drag-kind="station"],[data-drag-kind="drill"]');
 if(!handle)return;
 drag={kind:handle.dataset.dragKind,id:handle.dataset.dragId,rotationId:handle.dataset.rotationId||null,startX:event.clientX,startY:event.clientY,pointerType:event.pointerType,handle,active:false,target:null,hit:null,ghost:null};
 try{handle.setPointerCapture(event.pointerId);}catch{}
 if(event.pointerType!=="mouse")drag.timer=setTimeout(()=>activatePlanDrag(event),230);
}
function movePlanDrag(event){
 if(!drag)return;
 const distance=Math.hypot(event.clientX-drag.startX,event.clientY-drag.startY);
 if(!drag.active){
  if(drag.pointerType==="mouse"&&distance>=4)activatePlanDrag(event);
  else if(drag.pointerType!=="mouse"&&distance>12){clearTimeout(drag.timer);drag=null;}
  if(!drag?.active)return;
 }
 event.preventDefault();
 const scroller=$("main-content"),bounds=scroller.getBoundingClientRect(),edge=64;
 if(event.clientY<bounds.top+edge)scroller.scrollTop-=Math.max(7,(bounds.top+edge-event.clientY)*.32);
 else if(event.clientY>bounds.bottom-edge)scroller.scrollTop+=Math.max(7,(event.clientY-(bounds.bottom-edge))*.32);
 if(drag.ghost){drag.ghost.style.left=(event.clientX-drag.ghostX)+"px";drag.ghost.style.top=(event.clientY-drag.ghostY)+"px";}
 document.querySelectorAll(".drop-target,.drop-before,.drop-after").forEach(el=>el.classList.remove("drop-target","drop-before","drop-after"));
 const hit=document.elementFromPoint(event.clientX,event.clientY);
 const station=hit?.closest("[data-drop-station]");
 const block=hit?.closest("[data-block-id]");
 const root=hit?.closest("[data-drop-root]");
 drag.hit=hit||null;
 drag.target=station||block||root||null;
 const card=hit?.closest("[data-drill-card]");
 if(drag.kind==="drill"&&card&&card.dataset.drillCard!==drag.id){
  const rect=card.getBoundingClientRect();
  card.classList.add(event.clientY>rect.top+rect.height/2?"drop-after":"drop-before");
 }else if(drag.kind==="block"&&block&&block.dataset.blockId!==drag.id)block.classList.add("drop-before");
 else if(drag.kind==="station"&&station&&station.dataset.dropStation!==drag.id)station.classList.add("drop-before");
 else drag.target?.classList.add("drop-target");
}
function nextDropId(card,after,station){
 if(!after)return card.dataset.drillCard||null;
 if(station){
  const cards=[...card.closest(".station-drills").querySelectorAll(":scope > [data-drill-card]")];
  return cards[cards.indexOf(card)+1]?.dataset.drillCard||null;
 }
 const wrapper=card.closest(".plan-block-wrap");
 let next=wrapper?.nextElementSibling;
 while(next&&!next.matches("[data-block-id]"))next=next.nextElementSibling;
 return next?.dataset.blockId||null;
}
function endPlanDrag(event){
 if(!drag)return;
 const item=drag;clearTimeout(item.timer);drag=null;
 document.body.classList.remove("dragging-active");
 item.ghost?.remove();
 document.querySelectorAll(".dragging,.drop-target,.drop-before,.drop-after").forEach(el=>el.classList.remove("dragging","drop-target","drop-before","drop-after"));
 if(!item.active||!item.target)return;
 const hit=item.hit||event.target;
 const station=hit.closest?.("[data-drop-station]")||item.target.closest("[data-drop-station]");
 const card=hit.closest?.("[data-drill-card]");
 if(item.kind==="drill"){
  if(card?.dataset.drillCard===item.id)return;
  if(station){
   const after=card&&event.clientY>card.getBoundingClientRect().top+card.getBoundingClientRect().height/2;
   practice.moveScheduledDrill(item.id,station.dataset.dropStation,card?nextDropId(card,after,true):null);
  }else{
   const block=hit.closest?.("[data-block-id]")||item.target.closest("[data-block-id]");
   if(block?.dataset.blockId===item.id)return;
   const after=card&&event.clientY>card.getBoundingClientRect().top+card.getBoundingClientRect().height/2;
   const beforeId=card?nextDropId(card,after,false):block?.dataset.blockId||null;
   practice.moveScheduledDrill(item.id,null,beforeId);
  }
  renderApp();return;
 }
 if(item.kind==="block"){
  const block=hit.closest?.("[data-block-id]")||item.target.closest("[data-block-id]");
  if(block&&block.dataset.blockId!==item.id){practice.reorderScheduledBlock(item.id,block.dataset.blockId);renderApp();}
  return;
 }
 if(item.kind==="station"){
  if(station&&station.dataset.parentRotation===item.rotationId){
   if(station.dataset.dropStation!==item.id)practice.reorderStation(item.rotationId,item.id,station.dataset.dropStation);
  }else{
   const block=hit.closest?.("[data-block-id]")||item.target.closest("[data-block-id]");
   const beforeBlockId=station?.dataset.parentRotation||block?.dataset.blockId||null;
   practice.moveStationToSchedule(item.rotationId,item.id,beforeBlockId);
  }
  renderApp();
 }
}
function registerEvents(){
 document.addEventListener("click",handleClick);
 document.addEventListener("pointerdown",event=>{const dialog=$("drill-sheet"),dropdown=dialog.querySelector(".skill-picker-dropdown");skillDropdownBackdropDismiss=false;if(dropdown?.open&&!dropdown.contains(event.target)){dropdown.open=false;if(event.target===dialog)skillDropdownBackdropDismiss=true;}});
 document.addEventListener("click",event=>{document.querySelectorAll("details.tag-filter[open]").forEach(dropdown=>{if(!dropdown.contains(event.target))dropdown.open=false;});});
 document.addEventListener("keydown",event=>{if(event.key==="Escape"){const open=[...document.querySelectorAll("details.tag-filter[open]")];if(open.length){open.forEach(dropdown=>dropdown.open=false);event.preventDefault();event.stopPropagation();}}});
 $("brand-home").addEventListener("click",()=>{if(state.live.active){pendingExitView="plans-list";pendingExitTeamId=null;show("exit-live-sheet");return;}state.view="plans";state.planDetailOpen=false;renderApp();});
 $("toast-undo").addEventListener("click",()=>{if(undo()){renderApp();toast("Change undone.");}});
 $("create-plan").addEventListener("click",createPlan);
 $("plans-team-select").addEventListener("change",e=>switchTeam(e.target.value));
 $("back-to-plans").addEventListener("click",()=>{if(state.live.active){pendingExitView="plans-list";pendingExitTeamId=null;show("exit-live-sheet");return;}state.planDetailOpen=false;renderApp();});
 $("plan-name").addEventListener("change",e=>updatePlan("name",e.target.value.trim()||"Practice plan"));
 $("plan-date").addEventListener("change",e=>updatePlan("date",e.target.value));
 $("plan-start").addEventListener("change",e=>updatePlan("start",e.target.value));
 $("plan-end").addEventListener("change",e=>updatePlan("end",e.target.value));
 $("add-drill-to-plan").addEventListener("click",()=>openBank(null));
 $("add-station").addEventListener("click",()=>openStation());
 $("fit-practice").addEventListener("click",fitCurrentPlan);
 $("duplicate-plan").addEventListener("click",openDuplicate);
 $("confirm-duplicate").addEventListener("click",()=>duplicatePractice($("duplicate-team-select").value));
 $("save-to-bank").addEventListener("click",saveToBank);
 $("live-exit").addEventListener("click",()=>show("exit-live-sheet"));
 $("confirm-exit-live").addEventListener("click",()=>{const next=pendingExitView,teamId=pendingExitTeamId;pendingExitView=null;pendingExitTeamId=null;close("exit-live-sheet");endLiveSession(false);if(next==="plans-list"){state.view="plans";state.planDetailOpen=false;}else if(next==="switch-team"&&teamId){setActiveTeam(teamId);state.selectedTeamId=teamId;state.statsTeamId=teamId;state.planDetailOpen=false;}else if(next)state.view=next;renderApp();toast("Practice ended.");});
 $("exit-live-sheet").addEventListener("close",()=>{pendingExitView=null;pendingExitTeamId=null;});
 $("live-start").addEventListener("click",startLive);
 $("live-next").addEventListener("click",advanceLive);
 $("live-previous").addEventListener("click",previousLive);

 $("plan-equipment").addEventListener("click",openEquipment);
 $("equipment-done").addEventListener("click",()=>{const shouldStart=pendingLiveStart;pendingLiveStart=false;close("equipment-sheet");if(shouldStart)beginLive();});
 $("equipment-sheet").addEventListener("close",()=>{pendingLiveStart=false;$("equipment-done").textContent="Done";});
 const pdf=async()=>{
  try{
   const result=await exportPracticePDF();
   if(!result.ok)return toast(result.message);
   if(result.overflow)toast("PDF shared, but a drill’s instructions may exceed the printable area. Shorten that drill’s notes.");
   else toast((result.delivery?.method==="share"?"Share sheet opened":"PDF downloaded")+" · "+result.pages+" page"+(result.pages===1?"":"s"));
  }catch(error){console.error("PDF export failed",error);toast(error.message||"Could not export the PDF.");}
 };
 $("plan-pdf").addEventListener("click",pdf);
 $("header-menu").addEventListener("click",()=>show("backup-sheet"));
 $("export-backup").addEventListener("click",async()=>{
  const button=$("export-backup");button.disabled=true;
  try{const delivery=await exportBackup();close("backup-sheet");toast(delivery.method==="share"?"Share sheet opened":"Backup downloaded.");}
  catch(error){console.error("Backup export failed",error);toast(error.message||"Could not export the backup.");}
  finally{button.disabled=false;}
 });
 $("import-backup").addEventListener("click",()=>$("backup-file").click());
 $("backup-file").addEventListener("change",backupRestore);
 $("practice-bank-search").addEventListener("input",renderPracticeBankPanel);$("practice-bank-tag-options").addEventListener("change",renderPracticeBankPanel);$("practice-bank-sort").addEventListener("change",renderPracticeBankPanel);
 $("drill-search").addEventListener("input",renderApp);$("drill-tag-options").addEventListener("change",renderApp);$("drill-sort").addEventListener("change",renderApp);
 $("bank-search").addEventListener("input",renderBankPicker);$("bank-tag-options").addEventListener("change",renderBankPicker);$("bank-sort").addEventListener("change",renderBankPicker);$("bank-new-drill").addEventListener("click",()=>openDrillEditor("new-from-bank"));
 $("new-bank-drill").addEventListener("click",()=>openDrillEditor("new"));
 $("export-drills").addEventListener("click",async()=>{
  try{const delivery=await exportDrillLibrary();toast(delivery.method==="share"?"Share sheet opened":"Drill library downloaded.");}
  catch(error){console.error("Drill export failed",error);toast(error.message||"Could not export the drill library.");}
 });
 $("import-drills").addEventListener("click",()=>$("drill-import-file").click());
 $("drill-import-file").addEventListener("change",async event=>{const file=event.target.files?.[0];if(!file)return;try{if(file.size>5000000)throw new Error("File is too large.");const data=JSON.parse(await file.text()),items=Array.isArray(data)?data:data.drills;if(!Array.isArray(items))throw new Error("This file does not contain a drill library.");const clean=items.filter(x=>x&&typeof x.name==="string").map(x=>normalizeDrill({...x,id:uid("drill"),source:"custom",grouping:{groups:[]}}));if(!clean.length)throw new Error("No valid drills found.");remember();const names=new Set(state.drillBank.map(d=>d.name.toLowerCase()));const unique=clean.filter(d=>!names.has(d.name.toLowerCase()));state.drillBank.push(...unique);persist();renderApp();toast("Imported "+unique.length+" drill"+(unique.length===1?"":"s")+".");}catch(error){toast(error.message||"Could not import drills.");}finally{event.target.value="";}});
 $("drill-form").addEventListener("submit",saveDrill);$("delete-drill").addEventListener("click",deleteEditorDrill);
 $("edit-tags").addEventListener("change",()=>{const selected=$("edit-tags").querySelectorAll("input:checked").length;$("edit-skill-summary").textContent=selected?selected+" skills selected":"Select skills";});
 $("skill-list").addEventListener("change",event=>{const input=event.target.closest("[data-skill-name],[data-skill-color]");if(input)saveSkill(input.dataset.skillName||input.closest(".skill-edit-row")?.querySelector("[data-skill-name]")?.dataset.skillName);});
 $("add-equipment-row").addEventListener("click",()=>{const values=editorEquipment(true);values.push({name:"",quantity:1,perPlayer:false});renderEditorEquipment(values);});
 $("add-step").addEventListener("click",()=>{const values=editorSteps(true);values.push("");renderEditorSteps(values);});
 $("edit-equipment-rows").addEventListener("click",event=>{const button=event.target.closest("[data-remove-eq-row]");if(!button)return;const values=editorEquipment(true);values.splice(Number(button.dataset.removeEqRow),1);renderEditorEquipment(values);});
 $("edit-steps").addEventListener("click",event=>{const button=event.target.closest("[data-remove-step]");if(!button)return;const values=editorSteps(true);values.splice(Number(button.dataset.removeStep),1);renderEditorSteps(values);});
 let stepDrag=null;$("edit-steps").addEventListener("dragstart",event=>{const row=event.target.closest("[data-step-row]");if(!row)return;stepDrag=Number(row.dataset.stepRow);event.dataTransfer.effectAllowed="move";event.dataTransfer.setData("text/plain",String(stepDrag));});
 $("edit-steps").addEventListener("dragover",event=>{if(event.target.closest("[data-step-row]"))event.preventDefault();});
 $("edit-steps").addEventListener("drop",event=>{const row=event.target.closest("[data-step-row]");if(!row||stepDrag===null)return;event.preventDefault();const values=editorSteps(true),to=Number(row.dataset.stepRow),[value]=values.splice(stepDrag,1);values.splice(to,0,value);stepDrag=null;renderEditorSteps(values);});
 $("edit-steps").addEventListener("dragend",()=>{stepDrag=null;});
 $("add-lane").addEventListener("click",addLane);$("station-form").addEventListener("submit",saveStation);$("delete-station").addEventListener("click",deleteStation);

 $("plan-blocks").addEventListener("pointerdown",beginPlanDrag);document.addEventListener("pointermove",movePlanDrag,{passive:false});
 document.addEventListener("pointerup",endPlanDrag);document.addEventListener("pointercancel",endPlanDrag);
 document.addEventListener("keydown",event=>{if(event.key==="Escape"&&drag){clearTimeout(drag.timer);drag.ghost?.remove();drag=null;document.body.classList.remove("dragging-active");document.querySelectorAll(".dragging,.drop-target,.drop-before,.drop-after").forEach(el=>el.classList.remove("dragging","drop-target","drop-before","drop-after"));}});
 document.addEventListener("keydown",event=>{
  if(!["ArrowUp","ArrowDown"].includes(event.key))return;
  const handle=event.target.closest?.('[data-drag-kind="drill"],[data-drag-kind="station"],[data-drag-kind="block"]');
  if(!handle)return;
  const direction=event.key==="ArrowUp"?-1:1,kind=handle.dataset.dragKind;
  if(kind==="drill"){
   const card=handle.closest("[data-drill-card]"),station=card?.closest("[data-drop-station]");
   if(station){
    const cards=[...station.querySelectorAll(".station-drills > [data-drill-card]")],index=cards.indexOf(card);
    const before=direction<0?cards[index-1]?.dataset.drillCard:cards[index+2]?.dataset.drillCard||null;
    if(direction<0&&!before)return;
    practice.moveScheduledDrill(handle.dataset.dragId,station.dataset.dropStation,before);
   }else{
    const wrapper=card?.closest(".plan-block-wrap"),blocks=[...$("plan-blocks").querySelectorAll(":scope > [data-block-id]")],index=blocks.indexOf(wrapper);
    const before=direction<0?blocks[index-1]?.dataset.blockId:blocks[index+2]?.dataset.blockId||null;
    if(direction<0&&!before)return;
    practice.moveScheduledDrill(handle.dataset.dragId,null,before);
   }
  }else if(kind==="station"){
   const rotationId=handle.dataset.rotationId,lanes=[...handle.closest(".station-lanes").querySelectorAll(":scope > [data-drop-station]")],index=lanes.indexOf(handle.closest("[data-drop-station]"));
   const before=direction<0?lanes[index-1]?.dataset.dropStation:lanes[index+2]?.dataset.dropStation||null;
   if(direction<0&&!before)return;
   practice.reorderStation(rotationId,handle.dataset.dragId,before);
  }else{
   const block=handle.closest("[data-block-id]"),blocks=[...$("plan-blocks").querySelectorAll(":scope > [data-block-id]")],index=blocks.indexOf(block);
   const before=direction<0?blocks[index-1]?.dataset.blockId:blocks[index+2]?.dataset.blockId||null;
   if(direction<0&&!before)return;
   practice.reorderScheduledBlock(handle.dataset.dragId,before);
  }
  event.preventDefault();renderApp();
 });
 $("new-team").addEventListener("click",addTeamDialog);$("edit-team-name").addEventListener("click",renameTeamDialog);
 $("team-form").addEventListener("submit",submitTeam);$("delete-team").addEventListener("click",()=>deleteTeam());
 $("add-player").addEventListener("click",addPlayer);$("new-player-name").addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();addPlayer();}});
 $("roster-list").addEventListener("change",e=>{const input=e.target.closest("[data-player-id]");if(input)renamePlayer(input.dataset.playerId,input.value);});
 $("manage-skills").addEventListener("click",openSkills);$("add-skill").addEventListener("click",addSkillFromInput);
 $("new-skill-name").addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();addSkillFromInput();}});
 $("group-sheet").addEventListener("pointerdown",groupPointerDown);document.addEventListener("pointermove",groupPointerMove,{passive:false});
 document.addEventListener("pointerup",groupPointerUp);document.addEventListener("pointercancel",groupPointerUp);
 $("drill-group-board").addEventListener("change",e=>{const input=e.target.closest("[data-group-name]");if(input)renameGroup(input.dataset.groupName,input.value);});
 $("stats-team-select").addEventListener("change",e=>{state.statsTeamId=e.target.value;renderApp();});
 $("stats-from").addEventListener("change",renderApp);$("stats-to").addEventListener("change",renderApp);
 $("stats-clear-range").addEventListener("click",()=>{$("stats-from").value="";$("stats-to").value="";renderApp();});
 document.querySelectorAll("dialog").forEach(dialog=>{
  dialog.addEventListener("click",event=>{if(event.target===dialog){if(dialog.id==="drill-sheet"&&skillDropdownBackdropDismiss){skillDropdownBackdropDismiss=false;return;}dialog.close();}});
  const grabber=dialog.querySelector(".sheet-grabber");
  if(grabber){
   let startY=null;
   grabber.addEventListener("pointerdown",e=>{startY=e.clientY;grabber.setPointerCapture(e.pointerId);});
   grabber.addEventListener("pointerup",e=>{if(startY!==null&&e.clientY-startY>80&&dialog.scrollTop<=4)dialog.close();startY=null;});
   grabber.addEventListener("pointercancel",()=>{startY=null;});
  }
 });
 document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible"&&state.live.active&&!wakeLock)requestWakeLock();});
 if(!Capacitor.isNativePlatform()&&"serviceWorker"in navigator)navigator.serviceWorker.register("./service-worker.js").catch(error=>console.warn("Service worker registration failed",error));
}

// ── Cloud account and synchronization ──────────────────────────────────────
let cloudApi=null;
let signedInUser=null;
let cloudReady=false;
let cloudUnsubscribe=null;
let cloudTimer=null;
let pendingCloudData=null;
let offlineDirtyData=null;
let cloudSaveActive=false;
let cloudActivation=0;
let eventsRegistered=false;
let androidBackHandlerRegistered=false;
let creatingAccount=false;
// Unique per open tab so another tab on the same device receives live updates.
const clientId=crypto.randomUUID();

function setCloudStatus(label,title=label,stateName="saved"){
 const status=$("save-status");
 if(!status)return;
 status.textContent=label;
 status.title=title;
 status.dataset.state=stateName;
}
function showAuthMessage(message,isError=true){
 const node=$("auth-message");
 if(!node)return;
 node.textContent=message||"";
 node.dataset.state=isError?"error":"info";
}
function friendlyAuthError(error){
 const messages={
  "auth/invalid-credential":"That email/password combination wasn't recognized.",
  "auth/user-not-found":"No account was found for that email address.",
  "auth/wrong-password":"The password is incorrect.",
  "auth/invalid-email":"Enter a valid email address.",
  "auth/weak-password":"Choose a password with at least 6 characters.",
  "auth/email-already-in-use":"An account already uses that email. Try signing in instead.",
  "auth/unauthorized-domain":"This website isn't authorized yet. Add mattswymer.github.io under Firebase Authentication → Settings → Authorized domains.",
  "auth/operation-not-allowed":"That sign-in method isn't enabled in Firebase Authentication.",
  "auth/popup-closed-by-user":"The Google sign-in window was closed before sign-in finished.",
  "auth/network-request-failed":"Could not reach Firebase. Check your internet connection.",
  "auth/too-many-requests":"Too many attempts. Wait a little and try again."
 };
 return messages[error?.code]||error?.message||"Something went wrong. Please try again.";
}
async function registerAndroidBackButton(){
 if(!isNativeApp()||androidBackHandlerRegistered)return;
 try{
  await App.addListener("backButton",async()=>{
   const dialogs=[...document.querySelectorAll("dialog[open]")];
   if(dialogs.length){dialogs[dialogs.length-1].close();return;}
   if(state.live.active){
    pendingExitView="plans-list";pendingExitTeamId=null;show("exit-live-sheet");return;
   }
   const planDetail=$("plan-detail-view");
   const detailIsVisible=!!planDetail&&!planDetail.hidden;
   if(state.view==="plans"&&detailIsVisible){
    state.planDetailOpen=false;
    renderApp();
    return;
   }
   if(state.view!=="plans"){
    state.view="plans";state.planDetailOpen=false;renderApp();return;
   }
   if(state.planDetailOpen){
    state.planDetailOpen=false;renderApp();return;
   }
   await App.exitApp();
  });
  androidBackHandlerRegistered=true;
 }catch(error){
  androidBackHandlerRegistered=false;
  console.error("Android back-button registration failed",error);
  toast("Android back navigation could not be initialized.");
 }
}
function registerAppOnce(){
 if(eventsRegistered)return;
 registerEvents();
 eventsRegistered=true;
 $("sign-out").addEventListener("click",async()=>{
  if(!cloudApi||!signedInUser)return;
  $("sign-out").disabled=true;
  await flushCloudSave();
  try{await cloudApi.signOut();}
  catch(error){toast("Could not sign out: "+friendlyAuthError(error));}
  finally{$("sign-out").disabled=false;}
 });
}
function queueCloudSave(data){
 if(!signedInUser)return;
 const copy=JSON.parse(JSON.stringify(data));
 if(!cloudReady){
  offlineDirtyData=copy;
  setCloudStatus("Saved locally","Changes are saved on this device. Cloud sync will resume when the connection returns.","saved");
  return;
 }
 pendingCloudData=copy;
 setCloudStatus("Syncing…","Your latest changes are being saved to Firebase.","saving");
 clearTimeout(cloudTimer);
 cloudTimer=setTimeout(flushCloudSave,700);
}
async function flushCloudSave(){
 if(!cloudReady||!signedInUser||!pendingCloudData||cloudSaveActive)return;
 clearTimeout(cloudTimer);cloudTimer=null;
 const sending=pendingCloudData;
 pendingCloudData=null;
 cloudSaveActive=true;
 let failed=false;
 try{
  await cloudApi.savePlannerState(signedInUser.uid,sending,clientId);
  if(!pendingCloudData)setCloudStatus("Synced","Your latest changes are saved in the cloud.","saved");
 }catch(error){
  failed=true;
  if(!pendingCloudData)pendingCloudData=sending;
  console.error("Planner cloud save failed",error);
  setCloudStatus("Local only","Your changes are safe on this device, but Firebase did not confirm the cloud save. Check your connection and Firebase rules.","error");
 }finally{
  cloudSaveActive=false;
  if(pendingCloudData&&!failed&&cloudReady&&signedInUser){
   cloudTimer=setTimeout(flushCloudSave,150);
  }
 }
}
function startCloudListener(user){
 if(cloudUnsubscribe){cloudUnsubscribe();cloudUnsubscribe=null;}
 let firstSnapshot=true;
 cloudUnsubscribe=cloudApi.watchPlannerState(user.uid,(remote,metadata)=>{
  if(firstSnapshot){firstSnapshot=false;return;}
  if(!cloudReady||!remote?.state||metadata?.fromCache||metadata?.hasPendingWrites)return;
  if(remote.clientId===clientId)return;
  if(cloudTimer||pendingCloudData||cloudSaveActive)return;
  loadApp(remote.state);
  renderApp();
  setCloudStatus("Synced","Updated from another device.","saved");
 },error=>{
  console.error("Planner cloud listener failed",error);
  setCloudStatus("Sync issue","Cloud updates from other devices are temporarily unavailable.","error");
 });
}
async function activateCloudUser(user){
 const activation=++cloudActivation;
 signedInUser=user;
 cloudReady=false;
 setCloudSaveHandler(null);
 if(cloudUnsubscribe){cloudUnsubscribe();cloudUnsubscribe=null;}
 $("auth-gate").hidden=false;
 $("app-shell").hidden=true;
 showAuthMessage("Loading your saved planner…",false);
 try{
  const remote=await cloudApi.getPlannerState(user.uid);
  if(activation!==cloudActivation)return;
  const unsynced=offlineDirtyData;
  if(unsynced)loadApp(unsynced);
  else if(remote?.state)loadApp(remote.state);
  else loadApp();

  $("account-label").textContent=user.displayName||user.email||"Signed in";
  $("sign-out").hidden=false;
  $("app-shell").hidden=false;
  $("auth-gate").hidden=true;
  registerAppOnce();
  setCloudSaveHandler(queueCloudSave);
  cloudReady=true;
  renderApp();

  if(unsynced||!remote){
   offlineDirtyData=null;
   pendingCloudData=getAppData();
   setCloudStatus("Syncing…","Uploading this device's saved planner data to Firebase.","saving");
   await flushCloudSave();
  }else{
   setCloudStatus("Synced","Your planner is loaded from Firebase.","saved");
  }
  startCloudListener(user);
 }catch(error){
  if(activation!==cloudActivation)return;
  console.error("Could not load planner cloud data",error);
  loadApp(offlineDirtyData||null);
  $("account-label").textContent=user.email||"Signed in (offline)";
  $("sign-out").hidden=false;
  $("app-shell").hidden=false;
  $("auth-gate").hidden=true;
  registerAppOnce();
  cloudReady=false;
  setCloudSaveHandler(queueCloudSave);
  renderApp();
  setCloudStatus("Saved locally","Cloud is unavailable. Your changes are being kept on this device until synchronization can resume.","error");
  toast("Cloud unavailable. Your planner is still usable and will save locally.");
 }
}
function openLocalPlanner(){
 cloudActivation++;
 if(cloudUnsubscribe){cloudUnsubscribe();cloudUnsubscribe=null;}
 signedInUser=null;cloudReady=false;offlineDirtyData=null;pendingCloudData=null;
 setCloudSaveHandler(null);
 loadApp();
 $("account-label").textContent="This device only";
 $("sign-out").hidden=true;
 $("auth-gate").hidden=true;
 $("app-shell").hidden=false;
 registerAppOnce();
 renderApp();
 setCloudStatus("Local only","You are using this device's saved copy. Sign in to synchronize with the cloud.","error");
}
function setAuthBusy(busy){
 $("google-sign-in").disabled=busy;
 $("auth-submit").disabled=busy;
 $("auth-mode-toggle").disabled=busy;
 $("forgot-password").disabled=busy;
}
function bindAuthControls(){
 $("auth-mode-toggle").addEventListener("click",()=>{
  creatingAccount=!creatingAccount;
  $("auth-submit").textContent=creatingAccount?"Create account":"Sign in";
  $("auth-mode-toggle").textContent=creatingAccount?"Already have an account? Sign in":"Need an account? Create one";
  $("auth-password").autocomplete=creatingAccount?"new-password":"current-password";
  showAuthMessage(creatingAccount?"Create your account with an email address and password.":"Sign in with your existing account.",false);
 });
 $("auth-form").addEventListener("submit",async event=>{
  event.preventDefault();
  const email=$("auth-email").value.trim();
  const password=$("auth-password").value;
  setAuthBusy(true);showAuthMessage(creatingAccount?"Creating account…":"Signing in…",false);
  try{
   if(creatingAccount)await cloudApi.createEmailAccount(email,password);
   else await cloudApi.signInEmail(email,password);
  }catch(error){showAuthMessage(friendlyAuthError(error));}
  finally{setAuthBusy(false);}
 });
 $("google-sign-in").addEventListener("click",async()=>{
  setAuthBusy(true);showAuthMessage("Opening Google sign-in…",false);
  try{await cloudApi.signInGoogle();}
  catch(error){showAuthMessage(friendlyAuthError(error));}
  finally{setAuthBusy(false);}
 });
 $("forgot-password").addEventListener("click",async()=>{
  const email=$("auth-email").value.trim();
  if(!email){showAuthMessage("Enter your email address first.");$("auth-email").focus();return;}
  try{await cloudApi.sendPasswordReset(email);showAuthMessage("Password reset email sent. Check your inbox.",false);}
  catch(error){showAuthMessage(friendlyAuthError(error));}
 });
}
$("auth-offline").addEventListener("click",openLocalPlanner);
window.addEventListener("online",()=>{
 if(!signedInUser)return;
 if(!cloudReady)activateCloudUser(signedInUser);
 else if(pendingCloudData)flushCloudSave();
 else queueCloudSave(getAppData());
});

async function startCloudApp(){
 await registerAndroidBackButton();
 showAuthMessage("Connecting to Firebase…",false);
 try{
  const module=await import("./services/cloud.js");
  cloudApi=await module.initializeCloud();
  bindAuthControls();
  cloudApi.onAuthStateChanged(user=>{
   if(user)activateCloudUser(user);
   else{
    cloudActivation++;
    if(cloudUnsubscribe){cloudUnsubscribe();cloudUnsubscribe=null;}
    signedInUser=null;cloudReady=false;offlineDirtyData=null;pendingCloudData=null;
    setCloudSaveHandler(null);
    $("app-shell").hidden=true;
    $("auth-gate").hidden=false;
    $("sign-out").hidden=true;
    showAuthMessage("Sign in to load your cloud-saved practices.",false);
    if(!navigator.onLine)$("auth-offline").hidden=false;
   }
  });
 }catch(error){
  console.error("Firebase initialization failed",error);
  showAuthMessage("Cloud sign-in could not load. Check your internet connection, or open the saved copy on this device.",true);
  $("auth-offline").hidden=false;
 }
}
startCloudApp();
