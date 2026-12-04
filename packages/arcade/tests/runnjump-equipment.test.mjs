import test from "node:test";
import assert from "node:assert/strict";
import { normalizeGame, normalizeRunNJumpLoadout, normalizeRunNJumpDefense, normalizeRunNJumpWeapon, defineGameFormat, createStage, createCampaign, createStageRecorder, replayStage, neutralInput, collectRunNJumpWeapon, equipRunNJumpWeapon, hurtPlayer, killPlayer, satellitePosition, PAD_ACTIONS, PAD_STICKS } from "../runnjump/index.js";
import { resolveStick } from "../core/stick.js";
function equipmentGame(extra = {}) {
  return normalizeGame({
    weapons: [{id:"red",tag:"standard",damage:2,fireRate:2},{id:"blue",tag:"standard",damage:3,fireRate:4},{id:"heavy",tag:"heavy",damage:5}],
    defenses: [{id:"field",type:"forcefield",capacity:3,rechargeDelay:0.5,rechargeRate:2,damageMultiplier:0.5}],
    player: {abilities:{shoot:true}, health:{model:"hits",max:10}, loadout:{capacity:3,inventory:["red","blue","heavy"],slots:[{id:"one",accepts:"standard",weaponId:"red"},{id:"two",accepts:"any",weaponId:"blue"}]}},
    levels:[{cols:20,rows:10,tiles:[...Array(180).fill(0),...Array(20).fill(1)],spawns:[{x:20,y:100},{x:20,y:100}],camera:{mode:"fixed",viewCols:20,viewRows:10}}],
    ...extra,
  });
}
const tick = (stage, pad = {}, count = 1) => { for (let i=0;i<count;i++) stage.step(1/60,[{...neutralInput(),...pad}]); };

test("v4 equipment is bounded, portable and absent in migrated legacy documents",()=>{
 const game=equipmentGame(),format=defineGameFormat(); assert.equal(game.version,4);
 assert.deepEqual(normalizeGame(format.parse(format.serialize(game))),game);
 for(const version of [1,2,3]) {const old=format.parse({version});assert.equal(old.weapons,undefined);assert.equal(old.player.loadout,undefined);assert.equal(old.player.defenseId,undefined);}
 assert.equal(normalizeRunNJumpLoadout({capacity:Infinity,slots:Array(20).fill(null)}).slots.length,4);
 assert.equal(normalizeRunNJumpLoadout({capacity:999,inventory:Array(30).fill("same")}).inventory.length,1);
 for(const value of [null,{}, {capacity:NaN,rechargeDelay:Infinity}]) assert.ok(Number.isFinite(normalizeRunNJumpDefense(value).capacity));
 assert.equal(normalizeRunNJumpWeapon({damage:0}).damage,1);
});
test("simultaneous slots use separate damage/cooldowns; switching never resets a weapon",()=>{
 const stage=createStage(equipmentGame()), player=stage.state.players[0];tick(stage,{fire:true});
 assert.deepEqual(stage.state.actors.filter(a=>a.kind==="projectile").map(a=>a.damage),[2,3]);
 assert.equal(stage.drainEvents().filter(e=>e.type==="fire").length,2);
 assert.equal(equipRunNJumpWeapon(stage,player,2),false); // heavy rejected by standard slot
 player.equipment.selected=1;assert.equal(equipRunNJumpWeapon(stage,player,2),true);
 assert.equal(equipRunNJumpWeapon(stage,player,0),false); // red already fitted to slot one
 const cooldown=player.equipment.cooldowns.blue;assert.equal(equipRunNJumpWeapon(stage,player,1),true);assert.equal(player.equipment.cooldowns.blue,cooldown);
 tick(stage,{fire:true});assert.equal(stage.drainEvents().filter(e=>e.type==="fire").length,0);
 tick(stage,{slotNext:true},5);assert.equal(player.equipment.selected,0); // edge once
});
test("pickup ownership, full inventories, duplicates and auto-equip are explicit",()=>{
 const game=equipmentGame();game.player.loadout.capacity=1;game.player.loadout.inventory=["red"];game.player.loadout.slots=[{id:"one",name:"one",accepts:"any",weaponId:"red"}];
 game.actors.push({...game.actors[0],id:"weapon-pickup",kind:"pickup",gravity:false,behaviors:[],pickup:{effect:"weapon",weaponId:"blue",value:0,duration:0}});
 game.levels[0].actors=[{id:"pickup",defId:"weapon-pickup",x:20,y:100,dir:1}];
 const stage=createStage(normalizeGame(game),{players:2});stage.state.players[1].equipment.inventory=[];stage.state.players[1].equipment.slots=[""];
 tick(stage);assert.deepEqual(stage.state.players[0].equipment.inventory,["red"]);assert.deepEqual(stage.state.players[1].equipment.inventory,["blue"]);assert.equal(stage.state.players[1].equipment.slots[0],"blue");
 assert.equal(collectRunNJumpWeapon(stage,stage.state.players[0],"blue"),false);assert.equal(collectRunNJumpWeapon(stage,stage.state.players[0],"red"),true);
});
test("shield absorbs first, damage modifiers apply only to overflow, empty hits reset recharge",()=>{
 const game=equipmentGame();game.player.defenseId="field";const stage=createStage(game),p=stage.state.players[0];
 hurtPlayer(stage,p,2);assert.equal(p.shield,1);assert.equal(p.hp,10);assert.ok(p.invuln>0);
 p.invuln=0;hurtPlayer(stage,p,5);assert.equal(p.shield,0);assert.equal(p.hp,8);
 tick(stage,{},20);p.invuln=0;hurtPlayer(stage,p,1);assert.equal(p.shieldWait,0.5);assert.equal(p.hp,7);
 tick(stage,{},29);assert.equal(p.shield,0);tick(stage,{},16);assert.ok(p.shield>0 && p.shield<1);
 killPlayer(stage,p);tick(stage,{},100);assert.equal(p.alive,true);assert.equal(p.shield,3);
});
test("player and satellite patterns are friendly, source-bound, and survive snapshot/restore",()=>{
 const game=equipmentGame();delete game.player.loadout;game.player.weapon.patternId="pattern-pendulum";game.player.satellite.enabled=true;game.player.satellite.patternId="pattern-pendulum";
 const stage=createStage(game);tick(stage,{fire:true},40);assert.ok(stage.state.patternShots.length>0);assert.ok(stage.state.patternShots.every(s=>s.team==="player" && s.owner===0));
 const events=stage.drainEvents();assert.ok(events.some(e=>e.type==="fire"));assert.ok(events.some(e=>e.type==="satellite-fire"));
 const snap=stage.snapshot();tick(stage,{fire:true},20);const expected=stage.snapshot();stage.restore(snap);tick(stage,{fire:true},20);assert.deepEqual(stage.snapshot(),expected);
});
test("equipped inventories and defenses survive campaign progression and fresh runs reset them",()=>{
 const game=equipmentGame();game.levels.push({...structuredClone(game.levels[0]),id:"second"});const campaign=createCampaign(game);
 const player=campaign.stage.state.players[0];player.equipment.selected=1;equipRunNJumpWeapon(campaign.stage,player,2);player.defenseId="field";
 const next=campaign.advance();assert.equal(next.state.players[0].equipment.slots[1],"heavy");assert.equal(next.state.players[0].shield,3);
 assert.equal(createCampaign(game).stage.state.players[0].equipment.slots[1],"blue");
});
test("four-seat equipment and all three quantized channels replay and round-trip in attract files",()=>{
 const game=equipmentGame();game.player.weapon.aimSource="stick";game.player.satellite.enabled=true;game.player.satellite.control={mode:"tether",aimSource:"independent",speed:180};game.player.satellite.loadout=structuredClone(game.player.loadout);
 const stage=createStage(game,{players:4}), recorder=createStageRecorder({players:4});
 for(let step=0;step<180;step++) { const inputs=Array.from({length:4},(_,seat)=>({...neutralInput(),fire:step%3===0,equipNext:step%40<10,slotNext:step%60===0,satEquip:step%47===0,move:resolveStick({x:seat%2?0.35:-0.35,y:0}),aim:resolveStick({x:0.2,y:-0.8}),satAim:resolveStick({x:0.6,y:0.4})}));recorder.capture(inputs);stage.step(1/60,inputs); }
 const log=recorder.toJSON();assert.equal(log.actions.length,PAD_ACTIONS.length*4);assert.equal(log.sticks.length,PAD_STICKS.length*4);
 assert.deepEqual(replayStage(game,log).snapshot(),stage.snapshot());game.attract={levelIndex:0,log};assert.deepEqual(normalizeGame(game).attract,game.attract);
 const at=satellitePosition(game.player,stage.state.players[0]);assert.ok(at.x>=0 && at.x<=320);
});

test("actor force fields absorb friendly pattern damage before hull and scoring",()=>{
 const game=equipmentGame();game.actors.push({...game.actors.find(a=>a.id==='walker'),id:'armored',hp:10,defenseId:'field',gravity:false,behaviors:[],touchDamage:0});game.levels[0].actors=[{id:'enemy',defId:'armored',x:140,y:50,dir:1}];
 const stage=createStage(normalizeGame(game)),enemy=stage.state.actors[0];
 const hit=(damage)=>{enemy.invuln=0;stage.state.patternShots.push({x:enemy.x+7,y:enemy.y+7,vx:0,vy:0,angularVelocity:0,acceleration:0,radius:3,age:0,lifetime:1,team:'player',owner:0,damage});tick(stage);};
 hit(2);assert.equal(enemy.shield,1);assert.equal(enemy.hp,10);hit(5);assert.equal(enemy.shield,0);assert.equal(enemy.hp,8);assert.equal(stage.state.score,0);
 assert.ok(stage.drainEvents().some(event=>event.type==='shield-hit' && event.source.defId==='armored'));
});
test("optional satellite hull and shield block enemy fire, die, and respawn without losing equipment",()=>{
 const game=equipmentGame();game.defenses[0].capacity=1;game.defenses[0].rechargeRate=0;game.player.satellite={...game.player.satellite,enabled:true,restAngle:0,durability:{hp:1,respawn:0.5,defenseId:'field'},loadout:structuredClone(game.player.loadout)};
 const stage=createStage(game),player=stage.state.players[0];
 const hit=()=>{player.satBody.invuln=0;const at=satellitePosition(game.player,player);stage.state.patternShots.push({...at,vx:0,vy:0,angularVelocity:0,acceleration:0,radius:3,age:0,lifetime:1});tick(stage);};
 hit();assert.equal(player.satBody.shield,0);assert.equal(player.satBody.hp,1);hit();assert.equal(player.satBody.alive,false);
 tick(stage,{},35);assert.equal(player.satBody.alive,true);assert.equal(player.satBody.shield,1);assert.deepEqual(player.satEquipment.inventory,['red','blue','heavy']);
 assert.ok(stage.drainEvents().some(event=>event.type==='satellite-death'));
});


test("authored weapon IDs cannot alias prototype properties, including after JSON restore", () => {
  for (const id of ["__proto__", "constructor", "toString"]) {
    const game = equipmentGame({ weapons: [{ id, damage: 2, fireRate: 2 }], player: { abilities: { shoot: true }, loadout: { inventory: [id], slots: [{ weaponId: id }] } } });
    const stage = createStage(game);
    stage.restore(JSON.parse(JSON.stringify(stage.snapshot())));
    tick(stage, { fire: true });
    assert.equal(stage.drainEvents().filter((event) => event.type === "fire").length, 1);
    assert.equal(Object.hasOwn(stage.state.players[0].equipment.cooldowns, id), true);
    tick(stage, { fire: true });
    assert.equal(stage.drainEvents().filter((event) => event.type === "fire").length, 0);
    assert.equal(Object.hasOwn(Object.prototype, "runtime"), false);
  }
});
