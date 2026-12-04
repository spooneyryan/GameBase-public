import test from "node:test";
import assert from "node:assert/strict";
import { normalizeGame, normalizeRunNJumpMotion, runNJumpMotionPosition, runNJumpMotionLength, runNJumpActorAim, runNJumpMuzzle, createStage, createStageRecorder, replayStage, neutralInput, triggerReaction, defineGameFormat } from "../runnjump/index.js";
import { movementPosition } from "../shmup/movement.js";
const dt=1/60;
function gameFor(motion, extra={}) { return normalizeGame({player:{abilities:{shoot:true},health:{model:"hits",max:99}},actors:[{id:"test",gravity:false,behaviors:[],motion,...extra}],levels:[{cols:40,rows:20,tiles:[...Array(760).fill(0),...Array(40).fill(1)],spawns:[{x:20,y:240}],camera:{mode:"fixed",viewCols:20,viewRows:15},actors:[{id:"test",defId:"test",x:230,y:60,dir:-1}]}]}); }
function tick(s,n=1){for(let i=0;i<n;i++) s.step(dt,[neutralInput()]);}
test("curves reuse Starline geometry; bounded controls and constant-distance Beziers round-trip",()=>{
 for(const pattern of ["straight","sine","zigzag","arc","bezier"]){ const m=normalizeRunNJumpMotion({pattern,angle:37});for(const t of [0,.1,1,3])assert.deepEqual(runNJumpMotionPosition(m,2,3,t),movementPosition(m,2,3,t)); }
 const m=normalizeRunNJumpMotion({pattern:"bezier",speed:60});let prev=runNJumpMotionPosition(m,0,0,0);
 for(let t=.02;t<runNJumpMotionLength(m)/60;t+=.02){const next=runNJumpMotionPosition(m,0,0,t);const d=Math.hypot(next.x-prev.x,next.y-prev.y);assert.ok(Math.abs(d-1.2)<.04,`${d}`);prev=next;}
 const game=gameFor(m,{indestructible:true,weapon:{mount:{x:18,y:-4},direction:"facing"}});const f=defineGameFormat();assert.deepEqual(normalizeGame(f.parse(f.serialize(game))),game);
 assert.equal(normalizeRunNJumpMotion({spin:Infinity,faceTravel:99}).spin,0);assert.equal(normalizeRunNJumpMotion({faceTravel:99}).faceTravel,1);
});
test("unobstructed pixel bodies follow preview, decorations follow exact curves, rollback and replay agree",()=>{
 for(const kind of ["enemy","decoration","solid"]){ const game=gameFor({pattern:"arc",speed:20,curve:45,spin:35,faceTravel:.7},{kind,solid:kind==="solid"});const s=createStage(game),rec=createStageRecorder(game);for(let i=0;i<90;i++){tick(s);rec.capture([neutralInput()]);}
 const a=s.state.actors[0],p=runNJumpMotionPosition(game.actors.find(a=>a.id==="test").motion,a.homeX,a.homeY,a.motionAge);assert.ok(Math.abs(a.x-p.x)<1);assert.ok(Math.abs(a.y-p.y)<1);
 const snap=s.snapshot();tick(s,30);const expected=s.snapshot();s.restore(snap);tick(s,30);assert.deepEqual(s.snapshot(),expected);
 const replay=replayStage(game,rec.toJSON());assert.deepEqual(replay.snapshot(),snap);
 }
});
test("new entry actors move offscreen but basic and pattern weapons wait for both view axes",()=>{
 for(const patternWeapon of [false,true]){const game=gameFor({pattern:"straight",speed:60},{weapon:patternWeapon?{patternId:"pattern-pendulum"}:{direction:"facing"},behaviors:patternWeapon?[]:[{type:"turret",interval:.2}]});game.levels[0].actors[0].x=350;const s=createStage(game);tick(s,20);assert.equal(s.state.actors.length,1);assert.equal(s.state.patternShots.length,0);tick(s,30);assert.ok(patternWeapon?s.state.patternShots.length>0:s.state.actors.length>1);}
 const game=gameFor({pattern:"stationary"},{weapon:{patternId:"pattern-pendulum"}});game.levels[0].actors[0].y=-30;const s=createStage(game);tick(s,60);assert.equal(s.state.patternShots.length,0);
});
test("facing fire originates at the mounted marker with authored rotation and spin",()=>{
 const game=gameFor({pattern:"stationary",spin:60},{weapon:{direction:"facing",mount:{x:20,y:5}},behaviors:[{type:"turret",interval:2,speed:120}]});game.levels[0].actors[0].appearance={rotation:90};const s=createStage(game);tick(s);const a=s.state.actors[0],shot=s.state.actors[1],aim=runNJumpActorAim(a),m=runNJumpMuzzle({x:a.x+a.w/2,y:a.y+a.h/2},aim,{x:20,y:5});assert.ok(Math.abs(shot.homeX-(m.x-3))<=.5);assert.ok(Math.abs(shot.vx-aim.x*120)<1e-9);assert.ok(Math.abs(shot.vy-aim.y*120)<1e-9);
});
test("indestructibility consumes basic and pattern hits, keeps shields/hull/score and defeats stomp reactions",()=>{
 const game=gameFor(undefined,{indestructible:true,hp:2,defenseId:"field",score:500,reactions:[{when:"stomped",do:[{type:"die"},{type:"score",amount:500}]}]});game.defenses=[{id:"field",type:"forcefield",capacity:5,rechargeDelay:2,rechargeRate:0,damageMultiplier:1}];const s=createStage(normalizeGame(game)),a=s.state.actors[0],p=s.state.players[0];tick(s);
 for(const pattern of [false,true]){if(pattern)s.state.patternShots.push({id:123,x:a.x+5,y:a.y+5,vx:0,vy:0,radius:2,age:0,ttl:3,team:"player",owner:0,damage:99});else {s.spawnProjectile(p);const shot=s.state.actors.at(-1);Object.assign(shot,{x:a.x+5,y:a.y+5,vx:0,vy:0});}tick(s);assert.equal(s.state.actors.filter(a=>a.team==="player"&&a.alive).length,0);assert.equal(s.state.patternShots.length,0);}
 triggerReaction(s,a,"stomped",{player:p});assert.equal(a.alive,true);assert.equal(a.hp,2);assert.equal(a.shield,5);assert.equal(s.state.score,0);assert.ok(s.drainEvents().some(e=>e.type==="armor-hit"));
});

test("mounted simultaneous slots share exact origins for basic and pattern fire",()=>{
 const game=gameFor(undefined);game.weapons=[{id:"basic",mount:{x:9,y:9}},{id:"pattern",patternId:"pattern-pendulum"}];game.player.loadout={inventory:["basic","pattern"],slots:[{id:"a",weaponId:"basic",mount:{x:20,y:-5}},{id:"b",weaponId:"pattern",mount:{x:20,y:5}}]};
 const s=createStage(normalizeGame(game)),p=s.state.players[0];p.facing=1;s.step(dt,[{...neutralInput(),fire:true}]);const shot=s.state.actors.find(a=>a.team==="player");assert.equal(shot.homeX,0);assert.ok(Math.abs(shot.x+shot.w/2-(p.x+p.w/2+20+shot.vx*dt))<1);assert.ok(Math.abs(shot.y+shot.h/2-(p.y+p.h/2-5))<1);
 const snap=s.snapshot();tick(s,10);s.restore(snap);assert.deepEqual(s.snapshot(),snap);
});
test("path tiles obstruct bodies, and authored moving solids carry a standing player",()=>{
 const game=gameFor({pattern:"straight",speed:60});game.levels[0].actors[0].x=180;
 // Rebuild the main grid with a full-height blocking column.
 const cells=Array(800).fill(0);for(let y=0;y<20;y++)cells[y*40+9]=1;for(let x=0;x<40;x++)cells[19*40+x]=1;
 const blocked=createStage(normalizeGame({...game,levels:[{...game.levels[0],tiles:cells}]}));tick(blocked,50);assert.equal(blocked.state.actors[0].x,160);
 const platformGame=gameFor({pattern:"straight",speed:30,angle:180},{kind:"solid",solid:true,hitbox:{w:40,h:8}});platformGame.levels[0].spawns=[{x:235,y:40}];const stage=createStage(platformGame),p=stage.state.players[0];p.y=60-p.h;p.grounded=true;const x=p.x;tick(stage,30);assert.ok(p.x>x+10);assert.ok(Math.abs(p.y+p.h-stage.state.actors[0].y)<=1);
});

test("morphing onto a path starts from the current position and locomotion overrides cannot double-step it",()=>{
 const game=gameFor({pattern:"straight",speed:30});game.actors.push({...game.actors.find(a=>a.id==="test"),id:"other",motion:normalizeRunNJumpMotion({pattern:"straight",angle:180,speed:60})});const stage=createStage(game);tick(stage,30);const actor=stage.state.actors[0],x=actor.x;
 stage.morphActor(actor,"other");assert.equal(actor.homeX,x);assert.equal(actor.motionAge,0);actor.bOverride="fly";tick(stage,10);assert.equal(actor.x,x+10);
 stage.morphActor(actor,"walker");assert.equal(actor.motionAge,undefined);assert.equal(actor.motionRotation,undefined);
});

test("offstage entrants cross virtual solid borders but keep real tile collisions",()=>{
 for(const left of [true,false]) {const game=gameFor({pattern:"straight",speed:60,angle:left?180:0});game.levels[0].actors[0].x=left?-30:650;const stage=createStage(game);tick(stage,60);assert.ok(left?stage.state.actors[0].x>0:stage.state.actors[0].x<640);}
});
