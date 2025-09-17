// Horde Breaker - single-file vanilla JS game engine
// Requirements coverage:
// - HTML/CSS/JS game using canvas (this file + index.html + style.css)
// - 3 enemy types (Grunt, Runner, Brute)
// - ~100 upgrades with 25% JoJo, 25% Adventure Time themes
// - Dialog and scenes (intro, mid, ending)
// - JoJo-like abilities and Adventure Time flavor

(() => {
  'use strict';

  // Helpers
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const rand = (a = 1, b) => {
    if (b === undefined) { b = a; a = 0; }
    return a + Math.random() * (b - a);
  };
  const rint = (a, b) => Math.floor(rand(a, b + 1));
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const now = () => performance.now() / 1000; // seconds

  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const W = canvas.width, H = canvas.height;

  // UI elements
  const hud = {
    root: document.getElementById('hud'),
    hp: document.querySelector('#hp-bar span'),
    wave: document.getElementById('wave'),
    time: document.getElementById('time'),
    coins: document.getElementById('coins'),
    kills: document.getElementById('kills'),
    dmg: document.getElementById('stat-dmg'),
    rof: document.getElementById('stat-rof'),
    spd: document.getElementById('stat-spd'),
  debug: document.getElementById('debug'),
  };
  const menu = document.getElementById('menu');
  const btnStart = document.getElementById('btn-start');
  const dialog = {
    root: document.getElementById('dialog'),
    text: document.getElementById('dialog-text'),
  };
  const upgrade = {
    root: document.getElementById('upgrade'),
    cards: document.getElementById('upgrade-cards'),
    skip: document.getElementById('upgrade-skip'),
  };
  const ending = {
    root: document.getElementById('ending'),
    title: document.getElementById('ending-title'),
    text: document.getElementById('ending-text'),
    restart: document.getElementById('btn-restart'),
  };
  const btnFullscreen = document.getElementById('btn-fullscreen');

  // Input
  const keys = new Set();
  const mouse = { x: W / 2, y: H / 2, down: false, rdown: false };
  window.addEventListener('keydown', (e) => keys.add(e.key.toLowerCase()));
  window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
  window.addEventListener('keydown', (e) => {
    // Global shortcuts
    if (e.key === 'Escape') {
      // Close dialogs/upgrades if open
  if (!upgrade.root.classList.contains('hidden')) { upgrade.root.classList.add('hidden'); state.scene='game'; }
  if (!dialog.root.classList.contains('hidden')) { skipDialog(); e.preventDefault(); return; }
      if (!menu.classList.contains('hidden')) { /* keep menu */ }
    }
  // Dialog advance: ESC only
    // Allow Space/Enter to start the game from menu
    if (state.scene==='menu' && (e.key==='Enter' || e.key===' ' || e.key==='Space' || e.key==='Spacebar' || e.code==='Space')) {
      e.preventDefault(); btnStart.click(); return;
    }
  });
  canvas.addEventListener('mousemove', (e) => {
    const rect = canvas.getBoundingClientRect();
    mouse.x = (e.clientX - rect.left) * (canvas.width / rect.width);
    mouse.y = (e.clientY - rect.top) * (canvas.height / rect.height);
  });
  canvas.addEventListener('mousedown', (e) => { if (e.button === 0) mouse.down = true; if (e.button === 2) mouse.rdown = true; });
  canvas.addEventListener('mouseup', (e) => { if (e.button === 0) mouse.down = false; if (e.button === 2) mouse.rdown = false; });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  // Game state
  const state = {
    scene: 'menu', // menu | dialog | game | upgrade | ending
    t0: now(),
    time: 0,
    wave: 1,
    coins: 0,
    kills: 0,
    rngSeed: Math.floor(Math.random() * 1e9),
  };

  // Fullscreen helpers
  function isFullscreen(){ return !!document.fullscreenElement; }
  function updateFsButton(){ if (btnFullscreen) btnFullscreen.textContent = isFullscreen()? 'Exit Fullscreen' : 'Fullscreen'; }
  async function toggleFullscreen(){
    try {
      if (!isFullscreen()) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {}
    updateFsButton();
  }
  if (btnFullscreen){ btnFullscreen.onclick = toggleFullscreen; document.addEventListener('fullscreenchange', updateFsButton); updateFsButton(); }

  // Entities
  class Entity {
    constructor(x, y) { this.x = x; this.y = y; this.dead = false; }
    update(dt) {}
    draw() {}
  }

  class Player extends Entity {
    constructor(x, y) {
      super(x, y);
      this.radius = 14;
      this.speed = 150; // pixels/sec
      this.hpMax = 100;
      this.hp = this.hpMax;
      this.dmg = 1;
      this.fireRate = 2; // shots per sec
      this.fireCd = 0;
      this.crit = 0.05; // 5%
      this.critMult = 2;
      this.bullets = [];
      this.abilityCd = 0;
      this.ability = abilities.none;
      this.dashCd = 0; this.dashTime = 0; this.dashDir = {x:0,y:0};
      this.magnet = 0; // pickup radius
      this.regen = 0;
      this.onHitSlow = 0;
    }
    centerToMouse() {
      const dx = mouse.x - this.x; const dy = mouse.y - this.y; const d = Math.hypot(dx, dy) || 1; return { dx, dy, d, nx: dx / d, ny: dy / d };
    }
    shoot() {
      const aim = this.centerToMouse();
      const speed = 420 + upgrades.getStat('projSpeed');
      const spread = upgrades.getStat('spread');
      const angle = Math.atan2(aim.ny, aim.nx) + rand(-spread, spread);
      const vx = Math.cos(angle) * speed;
      const vy = Math.sin(angle) * speed;
      const size = 3 + upgrades.getStat('projSize');
      this.bullets.push(new Bullet(this.x, this.y, vx, vy, size, this.dmg, this.crit, this.critMult));
    }
    castAbility() { if (this.ability) this.ability.cast(this); }
    takeDamage(dmg) {
      const red = upgrades.getStat('dmgReduction');
      const final = Math.max(0, dmg * (1 - red));
      this.hp -= final;
      if (this.hp <= 0) {
        // Revive if available
        if (upgrades.getStat('revive') > 0) {
          upgrades.stats['revive'] = upgrades.getStat('revive') - 1;
          this.hp = Math.max(1, Math.floor(this.hpMax * 0.3));
          this.dashTime = 0.5; // brief i-frames via speed
        } else {
          this.hp = 0; this.dead = true; gameOver(false);
        }
      }
      if (this.onHitSlow > 0) timeScale = Math.max(0.2, timeScale - this.onHitSlow);
    }
    heal(h) { this.hp = Math.min(this.hpMax, this.hp + h); }
    update(dt) {
      // regen
      if (this.regen > 0) this.hp = Math.min(this.hpMax, this.hp + this.regen * dt);

      // movement
      let ax = 0, ay = 0;
      if (keys.has('w')) ay -= 1;
      if (keys.has('s')) ay += 1;
      if (keys.has('a')) ax -= 1;
      if (keys.has('d')) ax += 1;
      const n = Math.hypot(ax, ay) || 1; ax /= n; ay /= n;
      let spd = this.speed + upgrades.getStat('speed');
      if (this.dashTime > 0) { spd *= 3; this.dashTime -= dt; }
      this.x = clamp(this.x + ax * spd * dt, this.radius, W - this.radius);
      this.y = clamp(this.y + ay * spd * dt, this.radius, H - this.radius);

      // dash (rebound to 'E' to free Shift for ability)
      if (keys.has('e') && this.dashCd <= 0) {
        this.dashCd = 2 - upgrades.getStat('dashCdr');
        this.dashTime = 0.2 + upgrades.getStat('dashTime');
        this.dashDir = {x: ax, y: ay};
      } else {
        this.dashCd -= dt;
      }

      // shooting
      if (mouse.down || keys.has(' ')) {
        if (this.fireCd <= 0) {
          const mult = upgrades.getStat('multiShot') + 1;
          for (let i=0;i<mult;i++) this.shoot();
          this.fireCd = Math.max(0.05, 1 / (this.fireRate + upgrades.getStat('fireRate')));
        }
      }
      this.fireCd -= dt;

      // ability
    if (mouse.rdown || keys.has('shift')) {
        if (this.abilityCd <= 0) {
          this.castAbility();
          this.abilityCd = Math.max(0.5, this.ability.cooldown - upgrades.getStat('abilityCdr'));
      const heal = upgrades.getStat('healOnAbility'); if (heal>0) this.heal(heal);
        }
      }
      this.abilityCd -= dt;

      // bullets
      for (const b of this.bullets) b.update(dt);
      this.bullets = this.bullets.filter(b => !b.dead && b.x>-20 && b.y>-20 && b.x<W+20 && b.y<H+20);
    }
    draw() {
      // body
      ctx.save();
      ctx.translate(this.x, this.y);
      ctx.fillStyle = '#7cfae8';
      ctx.beginPath(); ctx.arc(0, 0, this.radius, 0, Math.PI * 2); ctx.fill();
      // facing line
      const a = Math.atan2(mouse.y - this.y, mouse.x - this.x);
      ctx.strokeStyle = '#2a3042'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(0,0); ctx.lineTo(Math.cos(a)*this.radius, Math.sin(a)*this.radius); ctx.stroke();
      ctx.restore();

      // bullets
      for (const b of this.bullets) b.draw();
    }
  }

  class Bullet extends Entity {
    constructor(x, y, vx, vy, r, dmg, critChance, critMult) {
  super(x, y); this.vx = vx; this.vy = vy; this.r = r; this.baseDmg = dmg; this.critChance = critChance; this.critMult = critMult; this.pierce = upgrades.getStat('pierce');
  this.explosive = false; // reserved if needed per-bullet
    }
    update(dt) { this.x += this.vx * dt; this.y += this.vy * dt; }
    draw() { ctx.fillStyle = '#ffce4b'; ctx.beginPath(); ctx.arc(this.x, this.y, this.r, 0, Math.PI*2); ctx.fill(); }
  }

  class Enemy extends Entity {
  constructor(x, y) { super(x, y); this.r = 12; this.hp = 6; this.maxHp = this.hp; this.spd = 60; this.damage = 10; this.color = '#ff5978'; this.coin = 1; }
    seek(px, py, dt) {
      const dx = px - this.x; const dy = py - this.y; const d = Math.hypot(dx, dy) || 1; const nx = dx/d, ny = dy/d;
      // No knockback: always seek the player
      this.x += nx*this.spd*dt; this.y += ny*this.spd*dt;
    }
    getHit(dmg, angle) {
      this.hp -= dmg; if (this.hp <= 0) { this.dead = true; state.kills++; state.coins += this.coin + upgrades.getStat('coinBonus'); }
    }
    update(dt) { this.seek(player.x, player.y, dt); if (Math.hypot(this.x-player.x, this.y-player.y) < this.r + player.radius) { player.takeDamage(this.damage); this.dead = true; }
    }
    draw() { ctx.fillStyle = this.color; ctx.beginPath(); ctx.arc(this.x, this.y, this.r, 0, Math.PI*2); ctx.fill(); }
  }

  class Runner extends Enemy {
  constructor(x, y){ super(x,y); this.r=10; this.hp=4; this.maxHp=this.hp; this.spd=120; this.damage=6; this.color='#ff9db0'; this.coin=1; }
  }
  class Brute extends Enemy {
  constructor(x, y){ super(x,y); this.r=16; this.hp=20; this.maxHp=this.hp; this.spd=40; this.damage=18; this.color='#ff335a'; this.coin=3; }
  }

  // Ability system (includes JoJo-like effects)
  const abilities = {
    none: { name:'None', cooldown: 3, cast(p){ /* no-op */ } },
    timestop: { name:'The World', cooldown: 14, cast(p){
      // Stop time briefly except player/bullets
      timeStop.t = 2 + upgrades.getStat('timestopDur');
      addDialog([
        'You whisper: "Road Roller Da!" Time quivers... everything slows to a crawl.',
      ]);
    }},
    oraBarrage: { name:'ORA Barrage', cooldown: 10, cast(p){
      // Fire a burst of punches as radial bullets
      for (let k=0;k<36;k++) {
        const ang = (k/36)*Math.PI*2;
        const vx = Math.cos(ang)*550; const vy = Math.sin(ang)*550;
        p.bullets.push(new Bullet(p.x, p.y, vx, vy, 4, p.dmg*2.5, p.crit+0.1, p.critMult+0.5));
      }
    }},
    standGuard: { name:'Stand Guard', cooldown: 12, cast(p){
      // Temporary damage reduction and regen
      const buff = { kind:'guard', t:5 + upgrades.getStat('guardDur'), apply(){ p.regen += 2; }, remove(){ p.regen -= 2; } };
      buff.apply && buff.apply();
      buffs.push(buff);
    }},
    finnSword: { name:'Grass Sword', cooldown: 9, cast(p){
      // Slash arc in front
      const aim = p.centerToMouse();
      slashes.push({x:p.x, y:p.y, a:Math.atan2(aim.ny,aim.nx), r:60, t:0.25, dmg:p.dmg*3});
    }},
    jakeStretch: { name:'Jake Stretch', cooldown: 11, cast(p){
      // Dash and leave damaging elastic trail
      p.dashTime = 0.35; trails.push({x0:p.x, y0:p.y, x1:p.x, y1:p.y, t:0.6});
    }},
  };

  let timeScale = 1;
  const timeStop = { t: 0 };
  const slashes = []; // melee arcs
  const trails = []; // damage trails
  const buffs = []; // timed player buffs
  const explosions = []; // visual explosions
  const fields = []; // domain/field effects

  // Upgrade catalog (~100)
  // Each upgrade has: id, name, desc, tags, rarity (common/rare/legendary), apply(player), showStats()
  const catalog = [];
  const addUp = (u) => catalog.push(u);

  // Utility for stat storage
  const upgrades = {
    taken: new Set(),
    stats: Object.create(null),
    getStat(k){ return this.stats[k] || 0; },
    add(k, v){ this.stats[k] = (this.stats[k]||0) + v; },
  };

  // Explosions
  function spawnExplosion(x, y, baseDmg, opts={}){
    const enabled = upgrades.getStat('boomEnabled')>0 || opts.force;
    if (!enabled) return;
    const radius = 48 + (upgrades.getStat('boomRadius')||0) * 1 + (opts.small? -16:0);
    const mult = 0.6 + (upgrades.getStat('boomDmg')||0);
    const dmg = Math.max(1, baseDmg * mult);
    // damage enemies in radius (instantaneous)
    for (const e of enemies){
      if (e.dead) continue; const d = Math.hypot(e.x-x, e.y-y); if (d <= radius){
        damageEnemy(e, dmg, Math.atan2(e.y-y, e.x-x));
      }
    }
    // shrapnel
    const sh = upgrades.getStat('boomShrapnel')||0;
    if (sh>0){
      const n = Math.min(24, sh);
      for (let i=0;i<n;i++){
        const ang = (i/n)*Math.PI*2 + rand(-0.1,0.1);
        const spd = 300 + rand(-40,40);
        player.bullets.push(new Bullet(x, y, Math.cos(ang)*spd, Math.sin(ang)*spd, 2, Math.max(1, baseDmg*0.35), player.crit*0.5, Math.max(1.5, player.critMult*0.8)));
      }
    }
    // cluster
    if (upgrades.getStat('boomCluster')>0){
      for (let i=0;i<3;i++){
        const ang = Math.random()*Math.PI*2; const d=rand(18,30);
        spawnExplosion(x+Math.cos(ang)*d, y+Math.sin(ang)*d, baseDmg*0.5, {force:true, small:true});
      }
    }
    // visuals
    explosions.push({x,y,t:0.25,r0:8,r1:radius});
  }

  // Fields/domains
  function spawnField(f){ fields.push(f); }
  function updateFields(dt){
    for (let i=fields.length-1;i>=0;i--){ const f=fields[i]; f.t -= dt; if (f.follow) { f.x = player.x; f.y = player.y; } if (f.t<=0) fields.splice(i,1); }
  }

  // Core stat upgrades (24 total -> 6 of each)
  for (let i=0;i<6;i++) addUp({ id:`dmg${i}`, name:`Sharper Shots ${i+1}`, desc:'+15% damage', tags:['Core'], rarity:'common', apply(p){ p.dmg *= 1.15; }, show:'DMG +15%' });
  for (let i=0;i<6;i++) addUp({ id:`firerate${i}`, name:`Trigger Discipline ${i+1}`, desc:'+15% fire rate', tags:['Core'], rarity:'common', apply(p){ p.fireRate *= 1.15; }, show:'ROF +15%' });
  for (let i=0;i<6;i++) addUp({ id:`speed${i}`, name:`Agility Training ${i+1}`, desc:'+10% move speed', tags:['Core'], rarity:'common', apply(p){ p.speed *= 1.10; }, show:'MSPD +10%' });
  for (let i=0;i<6;i++) addUp({ id:`health${i}`, name:`Tough Cookie ${i+1}`, desc:'+15 max HP', tags:['Core'], rarity:'common', apply(p){ p.hpMax += 15; p.hp += 15; }, show:'+15 HP' });

  // Projectile tuning (6 total)
  for (let i=0;i<2;i++) addUp({ id:`projspd${i}`, name:`Featherweight Rounds ${i+1}`, desc:'+60 projectile speed', tags:['Core'], rarity:'common', apply(){ upgrades.add('projSpeed', 60); }, show:'+60 Proj SPD' });
  for (let i=0;i<2;i++) addUp({ id:`pierce${i}`, name:`Overpenetration ${i+1}`, desc:'+1 pierce', tags:['Core'], rarity:'rare', apply(){ upgrades.add('pierce', 1); }, show:'+1 Pierce' });
  for (let i=0;i<2;i++) addUp({ id:`spread${i}`, name:`Tactical Spread ${i+1}`, desc:'-10% spread', tags:['Core'], rarity:'rare', apply(){ upgrades.add('spread', -0.05); }, show:'Spread -10%' });

  // Crit and economy (10 total)
  for (let i=0;i<5;i++) addUp({ id:`crit${i}`, name:`Lucky Shots ${i+1}`, desc:'+4% crit', tags:['Core'], rarity:'rare', apply(p){ p.crit += 0.04; }, show:'+4% Crit' });
  for (let i=0;i<3;i++) addUp({ id:`critmult${i}`, name:`Devastating Crits ${i+1}`, desc:'+0.5x crit dmg', tags:['Core'], rarity:'rare', apply(p){ p.critMult += 0.5; }, show:'+0.5x Crit Dmg' });
  for (let i=0;i<2;i++) addUp({ id:`coins${i}`, name:`Coin Purse ${i+1}`, desc:'+1 coin per kill', tags:['Core'], rarity:'rare', apply(){ upgrades.add('coinBonus', 1); }, show:'+1 Coin' });

  // Utility (6 total)
  addUp({ id:'magnet1', name:'Loot Magnet', desc:'+120 pickup radius', tags:['Core'], rarity:'common', apply(){ upgrades.add('magnet', 120); }, show:'+120 Magnet' });
  addUp({ id:'regen1', name:'Slow Regeneration', desc:'+0.5 hp/s', tags:['Core'], rarity:'common', apply(p){ p.regen += 0.5; }, show:'+0.5 hp/s' });
  addUp({ id:'dashcdr', name:'Fleet Footed', desc:'Dash cooldown -0.4s', tags:['Core'], rarity:'rare', apply(){ upgrades.add('dashCdr', 0.4); }, show:'Dash -0.4s' });
  addUp({ id:'abilitycdr1', name:'Battle Rhythm', desc:'Ability cooldown -1s', tags:['Core'], rarity:'rare', apply(){ upgrades.add('abilityCdr', 1); }, show:'Ability -1s' });
  addUp({ id:'dmgred1', name:'Kevlar Vest', desc:'5% damage reduction', tags:['Core'], rarity:'rare', apply(){ upgrades.add('dmgReduction', 0.05); }, show:'-5% Damage' });
  addUp({ id:'multishot1', name:'Double Tap', desc:'+1 multishot', tags:['Core'], rarity:'legendary', apply(){ upgrades.add('multiShot', 1); }, show:'+1 Projectile' });

  // JoJo-themed (25 items)
  const jojoTag = ['JoJo'];
  addUp({ id:'jo_timestop', name:'The World', desc:'Ability: Stop time briefly', tags:jojoTag, rarity:'legendary', apply(p){ p.ability = abilities.timestop; }, show:'Ability: Time Stop' });
  addUp({ id:'jo_starplatinum', name:'Star Platinum', desc:'+30% fire rate, ability: ORA Barrage', tags:jojoTag, rarity:'legendary', apply(p){ p.fireRate *= 1.3; p.ability = abilities.oraBarrage; }, show:'+30% ROF' });
  addUp({ id:'jo_hermit', name:'Hermit Purple', desc:'+vision, +coins on chain kills', tags:jojoTag, rarity:'rare', apply(){ upgrades.add('coinBonus', 1); }, show:'+1 Coin' });
  addUp({ id:'jo_crazyDiamond', name:'Crazy Diamond', desc:'On low HP, rapidly regenerate', tags:jojoTag, rarity:'rare', apply(p){ p.regen += 1; }, show:'+1 hp/s' });
  addUp({ id:'jo_kingCrimson', name:'King Crimson', desc:'Dodge window on dash', tags:jojoTag, rarity:'rare', apply(){ upgrades.add('dashTime', 0.1); }, show:'Dash +0.1s' });
  addUp({ id:'jo_killerQueen', name:'Killer Queen', desc:'Crits cause small explosions', tags:jojoTag, rarity:'legendary', apply(){ upgrades.add('boomOnCrit', 1); }, show:'Crit Explode' });
  addUp({ id:'jo_crazyNoises', name:'ORA ORA', desc:'+10% damage', tags:jojoTag, rarity:'common', apply(p){ p.dmg *= 1.10; }, show:'+10% DMG' });
  addUp({ id:'jo_zawardo', name:'Za Warudo Training', desc:'Time-stop lasts longer', tags:jojoTag, rarity:'rare', apply(){ upgrades.add('timestopDur', 0.7); }, show:'+0.7s TS' });
  addUp({ id:'jo_steelball', name:'Spin Mastery', desc:'+projectile speed', tags:jojoTag, rarity:'rare', apply(){ upgrades.add('projSpeed', 100); }, show:'+100 Proj SPD' });
  addUp({ id:'jo_crazyDiamond2', name:'Fix You Up', desc:'+15 max HP', tags:jojoTag, rarity:'common', apply(p){ p.hpMax += 15; p.hp += 15; }, show:'+15 HP' });
  addUp({ id:'jo_echoes', name:'Echoes ACT3', desc:'Shots slow enemies', tags:jojoTag, rarity:'rare', apply(){ upgrades.add('shotSlow', 0.2); }, show:'Shot Slow' });
  addUp({ id:'jo_mista', name:'Sex Pistols', desc:'+1 multishot', tags:jojoTag, rarity:'legendary', apply(){ upgrades.add('multiShot', 1); }, show:'+1 Projectile' });
  addUp({ id:'jo_cmoon', name:'C-Moon', desc:'+crit damage', tags:jojoTag, rarity:'rare', apply(p){ p.critMult += 0.5; }, show:'+0.5x Crit' });
  addUp({ id:'jo_d4c', name:'D4C', desc:'+crit chance', tags:jojoTag, rarity:'rare', apply(p){ p.crit += 0.06; }, show:'+6% Crit' });
  addUp({ id:'jo_anubis', name:'Anubis', desc:'Improves with each wave: +1% dmg/rof', tags:jojoTag, rarity:'rare', apply(){ upgrades.add('waveScaling', 1); }, show:'Wave scaling' });
  addUp({ id:'jo_tusk', name:'Tusk', desc:'Bullets pierce armor', tags:jojoTag, rarity:'rare', apply(){ upgrades.add('pierce', 1); }, show:'+1 Pierce' });
  addUp({ id:'jo_hierophant', name:'Hierophant Green', desc:'+range nets (trail dmg)', tags:jojoTag, rarity:'rare', apply(){ upgrades.add('trailDmg', 1); }, show:'Trail dmg' });
  addUp({ id:'jo_magician', name:'Magician’s Red', desc:'Bullets ignite (DoT)', tags:jojoTag, rarity:'rare', apply(){ upgrades.add('ignite', 1); }, show:'Ignite' });
  addUp({ id:'jo_crazyTrain', name:'Golden Wind', desc:'+move speed', tags:jojoTag, rarity:'common', apply(p){ p.speed *= 1.1; }, show:'+10% MSPD' });
  addUp({ id:'jo_stonefree', name:'Stone Free', desc:'Dash more often', tags:jojoTag, rarity:'rare', apply(){ upgrades.add('dashCdr', 0.6); }, show:'Dash -0.6s' });
  addUp({ id:'jo_redhot', name:'Red Hot Chili Pepper', desc:'+proj speed', tags:jojoTag, rarity:'rare', apply(){ upgrades.add('projSpeed', 120); }, show:'+120 Proj SPD' });
  addUp({ id:'jo_twowheels', name:'Two-Wheeled Pursuit', desc:'+move speed', tags:jojoTag, rarity:'common', apply(p){ p.speed *= 1.08; }, show:'+8% MSPD' });
  addUp({ id:'jo_heavensdoor', name:'Heaven’s Door', desc:'Occasional heal on kill', tags:jojoTag, rarity:'rare', apply(){ upgrades.add('healOnKill', 0.1); }, show:'Heal on Kill' });
  addUp({ id:'jo_greenDay', name:'Green Day', desc:'Enemies in trails take more dmg', tags:jojoTag, rarity:'rare', apply(){ upgrades.add('trailAmp', 0.25); }, show:'Trail Amp' });
  addUp({ id:'jo_bitesTheDust', name:'Bites the Dust', desc:'One-time revive at 30% HP', tags:jojoTag, rarity:'legendary', apply(){ upgrades.add('revive', 1); }, show:'Revive' });

  // Adventure Time-themed (25 items)
  const atTag = ['Adventure Time'];
  addUp({ id:'at_finn', name:'Hero’s Resolve', desc:'+15% damage', tags:atTag, rarity:'common', apply(p){ p.dmg *= 1.15; }, show:'+15% DMG' });
  addUp({ id:'at_jake', name:'Stretchy Powers', desc:'Ability: Jake Stretch', tags:atTag, rarity:'legendary', apply(p){ p.ability = abilities.jakeStretch; }, show:'Ability: Stretch' });
  addUp({ id:'at_pb', name:'Science Rules', desc:'+crit chance', tags:atTag, rarity:'rare', apply(p){ p.crit += 0.05; }, show:'+5% Crit' });
  addUp({ id:'at_marceline', name:'Vampire Queen', desc:'Lifesteal on hit', tags:atTag, rarity:'rare', apply(){ upgrades.add('lifesteal', 0.05); }, show:'5% Lifesteal' });
  addUp({ id:'at_ice', name:'Ice King’s Chill', desc:'Enemies slow near you', tags:atTag, rarity:'rare', apply(){ upgrades.add('auraSlow', 0.2); }, show:'Aura Slow' });
  addUp({ id:'at_bmo', name:'BMO Upgrade', desc:'+fire rate', tags:atTag, rarity:'common', apply(p){ p.fireRate *= 1.15; }, show:'+15% ROF' });
  addUp({ id:'at_lsp', name:'Lumpy Space Swagger', desc:'+coins on stylish kills', tags:atTag, rarity:'rare', apply(){ upgrades.add('coinBonus', 1); }, show:'+1 Coin' });
  addUp({ id:'at_flaming', name:'Flame Princess', desc:'Ignite enemies', tags:atTag, rarity:'rare', apply(){ upgrades.add('ignite', 1); }, show:'Ignite' });
  addUp({ id:'at_candy', name:'Candy Kingdom', desc:'+max HP', tags:atTag, rarity:'common', apply(p){ p.hpMax += 20; p.hp += 20; }, show:'+20 HP' });
  addUp({ id:'at_prismo', name:'Prismo’s Wish', desc:'Short rewind on death (revive)', tags:atTag, rarity:'legendary', apply(){ upgrades.add('revive', 1); }, show:'Revive' });
  addUp({ id:'at_grass', name:'Grass Sword', desc:'Ability: Grass Sword Slash', tags:atTag, rarity:'legendary', apply(p){ p.ability = abilities.finnSword; }, show:'Ability: Slash' });
  addUp({ id:'at_hambo', name:'Hambo', desc:'Heal on ability use', tags:atTag, rarity:'rare', apply(){ upgrades.add('healOnAbility', 10); }, show:'+10 HP on ability' });
  addUp({ id:'at_bubblegum', name:'Royal Strategy', desc:'+projectile speed', tags:atTag, rarity:'rare', apply(){ upgrades.add('projSpeed', 100); }, show:'+100 Proj SPD' });
  addUp({ id:'at_neptr', name:'NEPTR Pranks', desc:'Random bonus coins', tags:atTag, rarity:'rare', apply(){ upgrades.add('coinBonus', 1); }, show:'+1 Coin' });
  addUp({ id:'at_gunter', name:'Gunter Chaos', desc:'Occasional extra projectiles', tags:atTag, rarity:'rare', apply(){ upgrades.add('multiShot', 0.5); }, show:'Occasional +1' });
  addUp({ id:'at_hunson', name:'Nightosphere Power', desc:'+crit dmg', tags:atTag, rarity:'rare', apply(p){ p.critMult += 0.5; }, show:'+0.5x Crit' });
  addUp({ id:'at_peppermint', name:'Squire’s Aid', desc:'+regen', tags:atTag, rarity:'common', apply(p){ p.regen += 0.4; }, show:'+0.4 hp/s' });
  addUp({ id:'at_lemon', name:'Acceptable Training', desc:'+move speed', tags:atTag, rarity:'common', apply(p){ p.speed *= 1.08; }, show:'+8% MSPD' });
  addUp({ id:'at_magicman', name:'Magic Man', desc:'Random crit surge', tags:atTag, rarity:'rare', apply(){ upgrades.add('randomCritSurge', 1); }, show:'Crit Surges' });
  addUp({ id:'at_cinnamon', name:'Cinna-Boost', desc:'+fire rate', tags:atTag, rarity:'common', apply(p){ p.fireRate *= 1.1; }, show:'+10% ROF' });
  addUp({ id:'at_princess', name:'Many Princesses', desc:'+coins', tags:atTag, rarity:'common', apply(){ upgrades.add('coinBonus', 1); }, show:'+1 Coin' });
  addUp({ id:'at_tree', name:'Tree Trunks Pie', desc:'Heal on kill occasionally', tags:atTag, rarity:'rare', apply(){ upgrades.add('healOnKill', 0.15); }, show:'Heal on Kill' });
  addUp({ id:'at_golb', name:'GOLB’s Gaze', desc:'Enemies fear on slash', tags:atTag, rarity:'legendary', apply(){ upgrades.add('fearOnSlash', 1); }, show:'Fear on Slash' });
  addUp({ id:'at_snail', name:'Snail Luck', desc:'+crit', tags:atTag, rarity:'common', apply(p){ p.crit += 0.03; }, show:'+3% Crit' });
  addUp({ id:'at_joshua', name:'Joshua’s Wisdom', desc:'Ability cooldown -1s', tags:atTag, rarity:'rare', apply(){ upgrades.add('abilityCdr', 1); }, show:'Ability -1s' });

  // Filler themed/neutral to reach ~100
  const extra = [
    {id:'util1', name:'Adrenaline', desc:'+0.5 hp/s regen at <50% HP', apply(p){ p.regen += 0.2; }},
    {id:'util2', name:'Ball Bearings', desc:'+proj speed', apply(){ upgrades.add('projSpeed', 80); }},
    {id:'util3', name:'Bigger Wallet', desc:'+2 coins per wave', apply(){ upgrades.add('coinWave', 2); }},
    {id:'util4', name:'Serrated', desc:'Bleed on hit', apply(){ upgrades.add('bleed', 1); }},
  ];
  for (const e of extra) addUp({ id:e.id, name:e.name, desc:e.desc, tags:['Utility'], rarity:'common', apply:e.apply, show:e.desc });

  // Explosive bullets branch (20)
  addUp({ id:'boom_base', name:'Explosive Rounds', desc:'Bullets explode on impact', tags:['Explosives'], rarity:'rare', apply(){ upgrades.add('boomEnabled', 1); upgrades.add('boomOnHit', 1); }, show:'Enable Explosions' });
  addUp({ id:'boom_fuse', name:'Impact Fuses', desc:'Guaranteed explosion on every hit', tags:['Explosives'], rarity:'rare', apply(){ upgrades.add('boomOnHit', 1); }, show:'Explode on Hit' });
  for (let i=0;i<5;i++) addUp({ id:`boom_radius${i+1}`, name:`Packed Charge ${i+1}`, desc:'+8 explosion radius', tags:['Explosives'], rarity:'common', apply(){ upgrades.add('boomRadius', 8); }, show:'+8 Radius' });
  for (let i=0;i<4;i++) addUp({ id:`boom_dmg${i+1}`, name:`High Explosive ${i+1}`, desc:'+15% explosion damage', tags:['Explosives'], rarity:'rare', apply(){ upgrades.add('boomDmg', 0.15); }, show:'+15% Boom DMG' });
  for (let i=0;i<6;i++) addUp({ id:`boom_shrap${i+1}`, name:`Shrapnel ${i+1}`, desc:'+1 shrapnel per blast', tags:['Explosives'], rarity:'rare', apply(){ upgrades.add('boomShrapnel', 1); }, show:'+1 Shrapnel' });
  addUp({ id:'boom_cluster', name:'Cluster Munitions', desc:'Explosions split into mini-blasts', tags:['Explosives'], rarity:'legendary', apply(){ upgrades.add('boomCluster', 1); }, show:'Cluster Blasts' });
  addUp({ id:'boom_powder', name:'Enriched Powder', desc:'+0.5 flat bullet damage', tags:['Explosives'], rarity:'rare', apply(){ upgrades.add('flatDmg', 0.5); }, show:'+0.5 Flat DMG' });
  addUp({ id:'boom_pierce', name:'Reinforced Jackets', desc:'+1 pierce', tags:['Explosives'], rarity:'rare', apply(){ upgrades.add('pierce', 1); }, show:'+1 Pierce' });

  // Particle Accelerator (3)
  addUp({ id:'util_particle', name:'Particle Accelerator', desc:'Aura: deal damage = fire rate / distance', tags:['Science'], rarity:'legendary', apply(){ upgrades.add('particleAccel', 18); upgrades.add('particleRange', 240); }, show:'FR/distance aura' });
  addUp({ id:'util_particle_range', name:'Extended Collider', desc:'+60 Particle range', tags:['Science'], rarity:'rare', apply(){ upgrades.add('particleRange', 60); }, show:'+60 Range' });
  addUp({ id:'util_particle_scale', name:'Superconducting Coils', desc:'+6 Particle scaling', tags:['Science'], rarity:'rare', apply(){ upgrades.add('particleAccel', 6); }, show:'+6 Scale' });

  // JJK-themed set (50)
  const jjkTag=['JJK'];
  // Core Abilities
  addUp({ id:'jjk_domain_void', name:'Domain: Unlimited Void', desc:'Ability — massive stun field with DPS', tags:jjkTag, rarity:'legendary', apply(p){ p.ability = abilities.jjkDomainVoid; }, show:'Ability' });
  addUp({ id:'jjk_domain_malevolent', name:'Domain: Malevolent Shrine', desc:'Ability — slashing domain', tags:jjkTag, rarity:'legendary', apply(p){ p.ability = abilities.jjkDomainMalevolent; }, show:'Ability' });
  addUp({ id:'jjk_blue', name:'Cursed Technique: Blue', desc:'Ability — pull field', tags:jjkTag, rarity:'rare', apply(p){ p.ability = abilities.jjkBlue; }, show:'Ability' });
  addUp({ id:'jjk_red', name:'Cursed Technique: Red', desc:'Ability — push burst + explosion', tags:jjkTag, rarity:'legendary', apply(p){ p.ability = abilities.jjkRed; }, show:'Ability' });
  addUp({ id:'jjk_purple', name:'Hollow Purple', desc:'Ability — line of detonations', tags:jjkTag, rarity:'legendary', apply(p){ p.ability = abilities.jjkPurple; }, show:'Ability' });
  addUp({ id:'jjk_cleave', name:'Cleave', desc:'Ability — radial cleaves', tags:jjkTag, rarity:'rare', apply(p){ p.ability = abilities.jjkCleave; }, show:'Ability' });

  // Mahito’s Power (mythical)
  addUp({ id:'jjk_mahito', name:"Mahito's Power", desc:'Mythical — instantly kill enemies under 15% HP', tags:jjkTag, rarity:'mythical', apply(){ upgrades.add('mahito', 0.15); }, show:'Executes <15% HP' });

  // Domain supports
  for (let i=0;i<6;i++) addUp({ id:`jjk_domain_dur${i+1}`, name:`Domain Extension ${i+1}`, desc:'+0.4s domain duration', tags:jjkTag, rarity:'rare', apply(){ upgrades.add('domainDur', 0.4); }, show:'+0.4s Domain' });
  for (let i=0;i<5;i++) addUp({ id:`jjk_domain_rad${i+1}`, name:`Barrier Expansion ${i+1}`, desc:'+20 domain radius', tags:jjkTag, rarity:'rare', apply(){ upgrades.add('domainRad', 20); }, show:'+20 Radius' });
  for (let i=0;i<5;i++) addUp({ id:`jjk_domain_dps${i+1}`, name:`Cursed Overload ${i+1}`, desc:'+2 domain DPS', tags:jjkTag, rarity:'rare', apply(){ upgrades.add('domainDps', 2); }, show:'+2 DPS' });

  // Technique boosters
  for (let i=0;i<4;i++) addUp({ id:`jjk_blue_pull${i+1}`, name:`Blue Compression ${i+1}`, desc:'+80 Blue pull strength', tags:jjkTag, rarity:'rare', apply(){ upgrades.add('bluePull', 80); }, show:'+80 Pull' });
  for (let i=0;i<4;i++) addUp({ id:`jjk_red_push${i+1}`, name:`Red Repulsion ${i+1}`, desc:'+100 Red push strength', tags:jjkTag, rarity:'rare', apply(){ upgrades.add('redPush', 100); }, show:'+100 Push' });
  for (let i=0;i<4;i++) addUp({ id:`jjk_purple_pow${i+1}`, name:`Purple Singularity ${i+1}`, desc:'+0.2 Hollow Purple damage scale', tags:jjkTag, rarity:'legendary', apply(){ upgrades.add('purpleDmg', 0.2); }, show:'+0.2x Purple' });

  // Cursed energy stat augments
  for (let i=0;i<3;i++) addUp({ id:`jjk_ce_rof${i+1}`, name:`Cursed Flow ${i+1}`, desc:'+10% fire rate', tags:jjkTag, rarity:'common', apply(p){ p.fireRate *= 1.10; }, show:'+10% ROF' });
  for (let i=0;i<3;i++) addUp({ id:`jjk_ce_dmg${i+1}`, name:`Cursed Edge ${i+1}`, desc:'+10% damage', tags:jjkTag, rarity:'common', apply(p){ p.dmg *= 1.10; }, show:'+10% DMG' });
  for (let i=0;i<3;i++) addUp({ id:`jjk_ce_spd${i+1}`, name:`Cursed Step ${i+1}`, desc:'+8% move speed', tags:jjkTag, rarity:'common', apply(p){ p.speed *= 1.08; }, show:'+8% MSPD' });

  // Defensive JJK
  for (let i=0;i<2;i++) addUp({ id:`jjk_guard${i+1}`, name:`Simple Domain ${i+1}`, desc:'5% damage reduction', tags:jjkTag, rarity:'rare', apply(){ upgrades.add('dmgReduction', 0.05); }, show:'-5% Damage' });
  for (let i=0;i<2;i++) addUp({ id:`jjk_revive${i+1}`, name:`Reverse Cursed Technique ${i+1}`, desc:'One-time revive', tags:jjkTag, rarity:'legendary', apply(){ upgrades.add('revive', 1); }, show:'Revive' });
  for (let i=0;i<2;i++) addUp({ id:`jjk_heal${i+1}`, name:`Reverse Flow ${i+1}`, desc:'+0.5 hp/s regen', tags:jjkTag, rarity:'rare', apply(p){ p.regen += 0.5; }, show:'+0.5 hp/s' });

  // Utility/crit
  for (let i=0;i<2;i++) addUp({ id:`jjk_crit${i+1}`, name:`Sharper Curse ${i+1}`, desc:'+4% crit chance', tags:jjkTag, rarity:'rare', apply(p){ p.crit += 0.04; }, show:'+4% Crit' });
  for (let i=0;i<2;i++) addUp({ id:`jjk_critd${i+1}`, name:`Cursed Breach ${i+1}`, desc:'+0.5x crit damage', tags:jjkTag, rarity:'rare', apply(p){ p.critMult += 0.5; }, show:'+0.5x Crit' });
  for (let i=0;i<2;i++) addUp({ id:`jjk_multishot${i+1}`, name:`Splitting Curse ${i+1}`, desc:'+1 multishot', tags:jjkTag, rarity:'legendary', apply(){ upgrades.add('multiShot', 1); }, show:'+1 Projectile' });

  // 44 neutral extras to reach +67 new powerups
  for (let i=0;i<8;i++) addUp({ id:`neo_dmg${i+1}`, name:`Combat Drills ${i+1}`, desc:'+10% damage', tags:['Core'], rarity:'common', apply(p){ p.dmg *= 1.10; }, show:'+10% DMG' });
  for (let i=0;i<8;i++) addUp({ id:`neo_rof${i+1}`, name:`Trigger Tune ${i+1}`, desc:'+10% fire rate', tags:['Core'], rarity:'common', apply(p){ p.fireRate *= 1.10; }, show:'+10% ROF' });
  for (let i=0;i<6;i++) addUp({ id:`neo_spd${i+1}`, name:`Fleet Steps ${i+1}`, desc:'+8% move speed', tags:['Core'], rarity:'common', apply(p){ p.speed *= 1.08; }, show:'+8% MSPD' });
  for (let i=0;i<6;i++) addUp({ id:`neo_hp${i+1}`, name:`Plate Carrier ${i+1}`, desc:'+12 max HP', tags:['Core'], rarity:'common', apply(p){ p.hpMax += 12; p.hp += 12; }, show:'+12 HP' });
  for (let i=0;i<6;i++) addUp({ id:`neo_crit${i+1}`, name:`Sharpshooter ${i+1}`, desc:'+3% crit chance', tags:['Core'], rarity:'rare', apply(p){ p.crit += 0.03; }, show:'+3% Crit' });
  for (let i=0;i<4;i++) addUp({ id:`neo_critd${i+1}`, name:`Brutal Finish ${i+1}`, desc:'+0.4x crit damage', tags:['Core'], rarity:'rare', apply(p){ p.critMult += 0.4; }, show:'+0.4x Crit' });
  for (let i=0;i<6;i++) addUp({ id:`neo_ablcdr${i+1}`, name:`Battle Tempo ${i+1}`, desc:'Ability cooldown -0.6s', tags:['Core'], rarity:'rare', apply(){ upgrades.add('abilityCdr', 0.6); }, show:'Ability -0.6s' });

  // Ensure exactly 100 entries by padding neutrals only if necessary
  while (catalog.length < 100) {
    const id = `pad_${catalog.length}`;
    addUp({ id, name:`Training ${catalog.length-74}`, desc:'+5% damage', tags:['Core'], rarity:'common', apply(p){ p.dmg *= 1.05; }, show:'+5% DMG' });
  }

  // Upgrade draw/pick
  const rarityWeight = { common: 70, rare: 25, legendary: 5 };
  function rollUpgrades(n=3){
    const pool = catalog.filter(u=>!upgrades.taken.has(u.id));
    const weighted = [];
    for (const u of pool) for (let i=0;i<(rarityWeight[u.rarity]||1);i++) weighted.push(u);
    const out = [];
    for (let k=0;k<n && weighted.length>0;k++) {
      const u = pick(weighted);
      out.push(u);
      // remove similar from weighted to reduce dupes
      for (let i=weighted.length-1;i>=0;i--) if (weighted[i].id===u.id) weighted.splice(i,1);
    }
    return out;
  }

  function showUpgradeChoices() {
    state.scene = 'upgrade';
    upgrade.root.classList.remove('hidden');
    upgrade.cards.innerHTML = '';
    const choices = rollUpgrades(3);
    for (const u of choices) {
      const el = document.createElement('div'); el.className = 'card ' + (u.tags.includes('JoJo')? 'jojo ':'') + (u.tags.includes('Adventure Time')? 'at ':'') + (u.rarity||'common');
      el.innerHTML = `
        <div class="title">${u.name}</div>
        <div class="tags">${u.tags.map(t=>`<span class="tag">${t}</span>`).join('')}<span class="tag">${u.rarity||'common'}</span></div>
        <div class="desc">${u.desc}</div>
        <div class="stats">${u.show||''}</div>
        <button class="pick">Pick</button>
      `;
      el.querySelector('.pick').onclick = () => { pickUpgrade(u); };
      upgrade.cards.appendChild(el);
    }
  }

  function pickUpgrade(u){
    upgrades.taken.add(u.id);
    u.apply(player);
    upgrade.root.classList.add('hidden');
    state.scene = 'game';
    nextWave();
  }

  upgrade.skip.onclick = () => { upgrade.root.classList.add('hidden'); state.scene = 'game'; nextWave(); };

  // Dialog system
  const dialogQueue = [];
  function addDialog(lines){ dialogQueue.push(...lines); }
  function showDialog(lines){ addDialog(lines); advanceDialog(); }
  function advanceDialog(){
    if (dialogQueue.length===0) { dialog.root.classList.add('hidden'); resumeGame(); return; }
    const line = dialogQueue.shift();
    state.scene = 'dialog';
    dialog.root.classList.remove('hidden');
    dialog.text.textContent = line;
  }
  function skipDialog(){
    dialogQueue.length = 0;
    dialog.root.classList.add('hidden');
    resumeGame();
    state.scene = 'game';
  }
  // (Removed) Separate dialog key handler is no longer needed; dialog advance is handled in the global keydown
  // Dialog advance is ESC-only; disable click/touch-to-advance for consistency

  // Wave/Spawner
  const enemies = [];
  const pickups = [];
  function spawnEnemy(type){
    const x = Math.random()<0.5 ? (Math.random()<0.5? -20 : W+20) : rand(0, W);
    const y = Math.random()<0.5 ? rand(0, H) : (Math.random()<0.5? -20 : H+20);
    let e; if (type==='runner') e=new Runner(x,y); else if (type==='brute') e=new Brute(x,y); else e=new Enemy(x,y);
    enemies.push(e);
  }

  function nextWave(){
    const w = state.wave++;
    // wave composition
    const count = 6 + Math.floor(w*1.5);
    for (let i=0;i<count;i++) spawnEnemy('grunt');
    for (let i=0;i<Math.floor(w/2);i++) spawnEnemy('runner');
    for (let i=0;i<Math.floor(w/3);i++) spawnEnemy('brute');
    if (w===1) showDialog([
      'Mentor: Welcome to the Outskirts. Keep moving, keep shooting.',
      'Mentor: Between waves, select an upgrade. Some are… esoteric.']);
    if (w===5) showDialog(['A voice echoes: "ORA ORA ORA!" You feel a spectral power lingering.']);
    if (w===8) showDialog(['Finn: Algebraic! Take this sword swing if you need it.']);
  }

  function waveCleared(){ return enemies.length===0 && state.scene==='game'; }

  function gameOver(win){
    state.scene = 'ending';
    ending.root.classList.remove('hidden');
    hud.root.classList.add('hidden');
    ending.title.textContent = win? 'You Survived!' : 'You Died';
    ending.text.textContent = `Time ${state.time.toFixed(1)}s • Waves ${state.wave-1} • Kills ${state.kills} • Coins ${state.coins}`;
  }
  ending.restart.onclick = () => { window.location.reload(); };

  function pauseGame(){ timeScale = 0; }
  function resumeGame(){ timeScale = 1; }

  // Player init
  const player = new Player(W/2, H/2);

  // Menu start
  btnStart.onclick = () => {
    menu.classList.add('hidden');
    hud.root.classList.remove('hidden');
    state.scene = 'game';
    state.t0 = now();
    nextWave();
  // ensure canvas receives mouse events
  canvas.focus && canvas.focus();
  };

  // Combat interactions
  function circleHit(ax, ay, ar, bx, by, br){ return Math.hypot(ax-bx, ay-by) <= ar+br; }
  function damageEnemy(e, dmg, angle){
    // apply slows/ignite/bleed from upgrades
    if (upgrades.getStat('ignite')>0) e.onFire = 2;
    if (upgrades.getStat('bleed')>0) e.bleed = 2;
    const slow = upgrades.getStat('shotSlow'); if (slow>0) e.spd *= (1 - slow*0.5);
    e.getHit(dmg, angle);
    // Mahito: execute low-HP enemies
    const mah = upgrades.getStat('mahito');
    if (mah>0 && !e.dead && e.maxHp){
      const ratio = e.hp / e.maxHp;
      if (ratio <= mah){ e.dead = true; state.kills++; state.coins += e.coin + upgrades.getStat('coinBonus'); spawnExplosion(e.x, e.y, 6, {force:true, small:true}); }
    }
  }

  function updateBullets(dt){
    for (const b of player.bullets) {
      for (const e of enemies) {
        if (e.dead) continue;
        if (circleHit(b.x,b.y,b.r, e.x,e.y,e.r)){
          let dmg = b.baseDmg + upgrades.getStat('flatDmg');
          const crit = Math.random() < b.critChance + (upgrades.getStat('randomCritSurge')? Math.random()*0.05 : 0);
          if (crit) {
            dmg *= (b.critMult + upgrades.getStat('critMultBonus'));
            if (upgrades.getStat('boomOnCrit')>0) {
              // small AoE
              spawnExplosion(b.x, b.y, dmg*0.66, {force:true, small:true});
            }
          }
          damageEnemy(e, dmg, Math.atan2(e.y-b.y, e.x-b.x));
          if (upgrades.getStat('lifesteal')>0) player.heal(dmg*upgrades.getStat('lifesteal'));
          // spawn explosion on hit if contact fuse
          if (upgrades.getStat('boomEnabled')>0 && upgrades.getStat('boomOnHit')>0){
            spawnExplosion(b.x, b.y, dmg);
          }
          b.pierce -= 1; if (b.pierce < 0) {
            // explode on final impact if explosive rounds
            if (upgrades.getStat('boomEnabled')>0) spawnExplosion(b.x, b.y, dmg);
            b.dead = true; break; }
        }
      }
    }
  }

  function updateBuffs(dt){
    for (let i=buffs.length-1;i>=0;i--) {
      const b = buffs[i]; b.t -= dt; if (b.t<=0){ if (b.remove) b.remove(); buffs.splice(i,1); }
    }
  }

  function updateEnemies(dt){
    for (const e of enemies) {
      if (e.dead) continue;
      // domains/fields effects
      let stunned = false;
      for (const f of fields){
        const dx=e.x-f.x, dy=e.y-f.y; const d=Math.hypot(dx,dy);
        if (d<=f.r){
          if (f.type==='stun'){ stunned = true; if (f.dps) damageEnemy(e, f.dps*dt, Math.atan2(dy,dx)); }
          else if (f.type==='pull'){ const nx=(f.x-e.x)/(d||1), ny=(f.y-e.y)/(d||1); e.x += nx*(f.strength||200)*dt; e.y += ny*(f.strength||200)*dt; }
          else if (f.type==='push'){ const nx=(e.x-f.x)/(d||1), ny=(e.y-f.y)/(d||1); e.x += nx*(f.strength||250)*dt; e.y += ny*(f.strength||250)*dt; }
          else if (f.type==='slash'){ if (f.dps) damageEnemy(e, f.dps*dt, Math.atan2(dy,dx)); }
        }
      }
      // DoTs
      if (e.onFire) { e.onFire -= dt; if ((e.onFire % 0.4) < dt) e.hp -= 1 + upgrades.getStat('trailAmp'); }
      if (e.bleed) { e.bleed -= dt; if ((e.bleed % 0.6) < dt) e.hp -= 1; }

      // aura slow
      const dist = Math.hypot(e.x-player.x, e.y-player.y);
      const near = dist < 100 ? (1 - upgrades.getStat('auraSlow')) : 1;
  const orig = e.spd; e.spd *= near;
  if (!stunned) e.update(dt*(timeStop.t>0?0:1));
  e.spd = orig;

      // death check
      if (e.hp<=0 && !e.dead){ e.dead = true; state.kills++; state.coins += e.coin + upgrades.getStat('coinBonus'); if (upgrades.getStat('healOnKill')>0 && Math.random()<upgrades.getStat('healOnKill')) player.heal(8); }
    }
    // remove deads
    for (let i=enemies.length-1;i>=0;i--) if (enemies[i].dead) enemies.splice(i,1);
  }

  function updateMelee(dt){
    for (const s of slashes) {
      s.t -= dt; s.r += 120*dt; s.a += 6*dt;
      for (const e of enemies) {
        if (e.dead) continue;
        const d = Math.hypot(e.x - s.x, e.y - s.y);
        if (d < s.r + e.r + 20) {
          damageEnemy(e, s.dmg, Math.atan2(e.y-s.y, e.x-s.x));
          if (upgrades.getStat('fearOnSlash')>0) e.spd *= 0.3;
        }
      }
    }
    for (let i=slashes.length-1;i>=0;i--) if (slashes[i].t<=0) slashes.splice(i,1);
  }

  function updateTrails(dt){
    for (const t of trails) {
      t.t -= dt; t.x1 = player.x; t.y1 = player.y;
      for (const e of enemies) {
        if (e.dead) continue;
        // distance from segment
        const A = {x:t.x0,y:t.y0}, B = {x:t.x1,y:t.y1}, P = {x:e.x,y:e.y};
        const ABx=B.x-A.x, ABy=B.y-A.y; const tProj=((P.x-A.x)*ABx+(P.y-A.y)*ABy)/(ABx*ABx+ABy*ABy);
        const tt = clamp(tProj,0,1); const qx=A.x+ABx*tt, qy=A.y+ABy*tt; const d=Math.hypot(P.x-qx,P.y-qy);
        if (d < 30) damageEnemy(e, 2 + upgrades.getStat('trailAmp')*4, Math.atan2(e.y-player.y, e.x-player.x));
      }
    }
    for (let i=trails.length-1;i>=0;i--) if (trails[i].t<=0) trails.splice(i,1);
  }

  function updateExplosions(dt){
    for (let i=explosions.length-1;i>=0;i--){ const ex = explosions[i]; ex.t -= dt; if (ex.t<=0) explosions.splice(i,1); }
  }

  function updateJjkFields(dt){ updateFields(dt); }

  function drawExplosions(){
    if (explosions.length===0) return;
    ctx.save(); ctx.globalCompositeOperation='lighter';
    for (const ex of explosions){
      const k = 1 - (ex.t/0.25);
      const r = lerp(ex.r0, ex.r1, k);
      ctx.strokeStyle = 'rgba(255, 206, 75, '+(0.6*(1-k))+')';
      ctx.lineWidth = 6*(1-k)+2;
      ctx.beginPath(); ctx.arc(ex.x, ex.y, r, 0, Math.PI*2); ctx.stroke();
    }
    ctx.restore();
  }

  function updateParticleAccelerator(dt){
    const scale = upgrades.getStat('particleAccel'); if (!scale) return;
    const range = (upgrades.getStat('particleRange')||240);
    const minD = 36;
    for (const e of enemies){
      if (e.dead) continue; const dx=e.x-player.x, dy=e.y-player.y; const d=Math.hypot(dx,dy);
      if (d<=range){
        const perSec = (player.fireRate) / Math.max(d, minD) * scale;
        if (perSec>0) damageEnemy(e, perSec*dt, Math.atan2(dy,dx));
      }
    }
  }

  function applyWaveScaling(){
    if (upgrades.getStat('waveScaling')>0) {
      player.dmg *= 1.01; player.fireRate *= 1.01;
    }
  }

  // Rendering helpers
  function drawBg(){
    ctx.fillStyle = '#0a0b10'; ctx.fillRect(0,0,W,H);
    // vignette
    const g = ctx.createRadialGradient(W/2,H/2,50, W/2,H/2, Math.max(W,H));
    g.addColorStop(0,'rgba(255,255,255,0)'); g.addColorStop(1,'rgba(0,0,0,0.5)');
    ctx.fillStyle = g; ctx.fillRect(0,0,W,H);
  }
  function drawSlashes(){
    ctx.save(); ctx.globalCompositeOperation='lighter'; ctx.strokeStyle='#41d3a2'; ctx.lineWidth=6; for (const s of slashes){ ctx.beginPath(); ctx.arc(s.x,s.y,s.r,s.a-0.7,s.a+0.7); ctx.stroke(); } ctx.restore();
  }
  function drawTrails(){
    ctx.save(); ctx.globalAlpha=0.6; ctx.strokeStyle='#ffce4b'; ctx.lineWidth=12; for (const t of trails){ ctx.beginPath(); ctx.moveTo(t.x0,t.y0); ctx.lineTo(t.x1,t.y1); ctx.stroke(); } ctx.restore();
  }

  // JJK Abilities
  abilities.jjkDomainVoid = { name:'Domain: Unlimited Void', cooldown: 18, cast(p){
    const dur = 2.8 + upgrades.getStat('domainDur');
    const rad = 180 + upgrades.getStat('domainRad');
    const dps = 5 + upgrades.getStat('domainDps');
    spawnField({type:'stun', x:p.x, y:p.y, r:rad, t:dur, dps, follow:true});
    addDialog(['A surreal space blossoms — senses overload.']);
  }};
  abilities.jjkDomainMalevolent = { name:'Domain: Malevolent Shrine', cooldown: 20, cast(p){
    const dur = 3 + upgrades.getStat('domainDur');
    const rad = 220 + upgrades.getStat('domainRad');
    const dps = 8 + upgrades.getStat('domainDps');
    spawnField({type:'slash', x:p.x, y:p.y, r:rad, t:dur, dps, follow:true});
    addDialog(['Curses carve the air — countless slashes rend foes.']);
  }};
  abilities.jjkBlue = { name:'Cursed Technique: Blue', cooldown: 10, cast(p){
    const str = 220 + upgrades.getStat('bluePull');
    spawnField({type:'pull', x:p.x, y:p.y, r:220, t:2.2, strength:str, follow:true});
  }};
  abilities.jjkRed = { name:'Cursed Technique: Red', cooldown: 12, cast(p){
    const str = 300 + upgrades.getStat('redPush');
    spawnField({type:'push', x:p.x, y:p.y, r:220, t:1.6, strength:str, follow:true});
    spawnExplosion(p.x, p.y, p.dmg*6, {force:true});
  }};
  abilities.jjkPurple = { name:'Hollow Purple', cooldown: 16, cast(p){
    const aim = p.centerToMouse();
    const steps = 10; const step = 40;
    let bx=p.x, by=p.y; const bonus=1+ (upgrades.getStat('purpleDmg')||0);
    for (let i=0;i<steps;i++){ bx += aim.nx*step; by += aim.ny*step; spawnExplosion(bx, by, p.dmg*5*bonus, {force:true}); }
  }};
  abilities.jjkCleave = { name:'Cleave', cooldown: 8, cast(p){
    const base = p.dmg*4;
    for (let k=0;k<12;k++){
      const ang = (k/12)*Math.PI*2; slashes.push({x:p.x, y:p.y, a:ang, r:50, t:0.25, dmg:base});
    }
  }};

  // Main loop
  let last = now();
  function loop(){
    const t = now();
  let dt = (t - last) * timeScale; const dtRaw = (t - last); last = t;
    state.time += dt;
  if (timeStop.t>0){ timeStop.t = Math.max(0, timeStop.t - dtRaw); /* movement paused per entity elsewhere */ }

    drawBg();

    if (state.scene === 'game') {
      player.update(dt);
      updateBullets(dt);
      updateEnemies(dt);
      updateMelee(dt);
      updateTrails(dt);
  updateJjkFields(dt);
  updateExplosions(dt);
  updateParticleAccelerator(dt);
  updateBuffs(dt);

      // draw order
      drawTrails();
      for (const e of enemies) e.draw();
      drawSlashes();
  drawExplosions();
      player.draw();

      // wave clear check
      if (waveCleared()) {
        applyWaveScaling();
        state.coins += upgrades.getStat('coinWave')||0;
        showUpgradeChoices();
      }
    } else {
      // draw player/enemies faintly in background
      ctx.save(); ctx.globalAlpha = 0.2; for (const e of enemies) e.draw(); player.draw(); ctx.restore();
    }

    // HUD
    hud.hp.style.width = `${(player.hp/player.hpMax)*100}%`;
    hud.wave.textContent = `${state.wave}`;
    hud.time.textContent = `${Math.floor(state.time)}`;
    hud.coins.textContent = `${state.coins}`;
    hud.kills.textContent = `${state.kills}`;
    hud.dmg.textContent = `${player.dmg.toFixed(2)}`;
    hud.rof.textContent = `${(player.fireRate).toFixed(2)}/s`;
    hud.spd.textContent = `${Math.round(player.speed)}`;
  if (hud.debug) hud.debug.textContent = `Scene: ${state.scene} • Wave: ${state.wave} • Enemies: ${enemies.length} • tStop: ${timeStop.t.toFixed(2)}`;

    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);

})();
