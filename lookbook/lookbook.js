(() => {
  'use strict';
  const byId = id => document.getElementById(id);
  const frame = document.querySelector('form');
  const home = byId('home');
  const replay = byId('replay');
  const detail = () => frame.querySelector('[name=view]:checked').id.split('-')[0];
  const orientation = () => {
    const selected = byId(innerWidth > innerHeight ? 'wide' : 'tall');
    if (selected.checked) return;
    document.body.classList.add('rotating');
    selected.checked = true;
    void frame.offsetWidth;
    document.body.classList.remove('rotating');
  };
  orientation();
  addEventListener('resize', orientation);
  const models = frame.querySelector('.models'), glass = models.querySelector('.category-lens');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const list = ['p','air','z'];
  const shades = {p:0,air:0,z:0};
  let activeIndex = 0, position = 0, speed = 0, bulge = 0, bulgeSpeed = 0, previousTime = 0, raf = 0, drag = null;
  glass.style.transition='none';
  const rim=document.createElement('i');
  rim.className='prism-rim';
  glass.append(rim);
  const clamp = (n,lo,hi) => Math.max(lo,Math.min(hi,n));
  function paintLens(){
    const expansion = clamp(bulge,0,1.1);
    glass.style.transform='translate3d('+position*100+'%,-50%,0) scale('+(1+expansion*.064)+','+(1+expansion*.11)+')';
    glass.style.setProperty('--glint',(26+position*24)+'%');
    const edge=clamp(Math.abs(position-Math.round(position))*12,0,1);
    const dispersion=(2.6+expansion*2)*edge;
    const shift=(.66+expansion*.47)*edge;
    rim.style.opacity=String(edge*.69);
    rim.style.padding=dispersion+'px';
    rim.style.transform='translateX('+shift*Math.sign(speed)+'px)';
  }
  function snap(){
    cancelAnimationFrame(raf);
    raf = speed = bulge = bulgeSpeed = 0;
    position = activeIndex;
    paintLens();
  }
  function tick(now){
    const dt=clamp((now-previousTime)/1000,0,.033)/5;
    previousTime=now;
    const target=drag?.moving ? drag.at : activeIndex;
    const expanded=drag||Math.abs(activeIndex-position)>.05?1:0;
    const stiffness=drag?.moving?62:21;
    for(let n=0;n<5;n++){
      speed+=(stiffness**2*(target-position)-1.69*stiffness*speed)*dt;
      position=clamp(position+speed*dt,-.016,2.016);
      bulgeSpeed+=(650*(expanded-bulge)-36*bulgeSpeed)*dt;
      bulge+=bulgeSpeed*dt;
    }
    const done=Math.abs(position-target)<.0006&&Math.abs(speed)<.01&&Math.abs(expanded-bulge)<.002&&Math.abs(bulgeSpeed)<.04;
    if(done){position=target;bulge=expanded;speed=bulgeSpeed=0}
    paintLens();
    raf=done?0:requestAnimationFrame(tick);
  }
  function run(){
    if(reduced.matches||document.hidden){snap();return}
    if(!raf){previousTime=performance.now();raf=requestAnimationFrame(tick)}
  }

  // The photographed size ranges are request options, never a stock snapshot.
  // Keep controls mounted so a background refresh does not discard the customer's request.
  const defaultNote = frame.querySelector('.note').textContent;
  const grids = [...frame.querySelectorAll('.sizes')];
  for (const grid of grids) {
    const [id, index] = grid.dataset.v.split('-');
    grid.dataset.sku = frame.querySelector('.info.' + id).querySelectorAll('.swatch')[index].dataset.sku;
    for (let size = 220; size <= Number(grid.dataset.max); size += 5) {
      const input = document.createElement('input');
      input.type = 'radio';
      input.name = 'view';
      input.id = id + '-' + size + (index === '0' ? '' : '-v' + index);
      input.dataset.selected = grid.dataset.v;
      input.value = size;
      input.tabIndex = -1;
      input.setAttribute('aria-label', size + ' mm');
      const label = document.createElement('label');
      label.htmlFor = input.id;
      label.dataset.size = size;
      label.setAttribute('role', 'button');
      label.setAttribute('aria-label', size + ' mm');
      label.innerHTML = '<span class="lens"><span class="size-glass" aria-hidden="true"></span>' + size +
        '</span><strong>희망 사이즈 · ' + size + ' mm</strong>';
      grid.append(input, label);
    }
  }

  const sources = ['live_stock', 'smallsize_catalog', 'bigsize_catalog', 'af1_catalog'];
  const maxAge = 24 * 60 * 60 * 1000;
  const refreshEvery = 10 * 60 * 1000;
  // Match the other DSIS surfaces regardless of the kiosk's local time zone.
  function koreanTime(time) {
    const kst = new Date(time + 9 * 60 * 60 * 1000);
    return kst.toISOString().slice(5, 16).replace('-', '.').replace('T', ' ');
  }

  async function readStock(source) {
    try {
      const url = '../nike_kr_' + source + '.json?t=' + Date.now();
      const response = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(6000) });
      if (!response.ok) return null;
      const data = await response.json();
      const time = Date.parse(data.fetchedAt);
      if (!Number.isFinite(time)) return null;
      const items = source === 'live_stock'
        ? new Map(Object.entries({ ...data.items, ...data.recommended, ...data.extra }))
        : new Map(data.items.map(item => [item.sku, item]));
      return { source, time, items };
    } catch {
      return null;
    }
  }

  function stockFor(sku, snapshots) {
    const now = Date.now();
    const matches = snapshots.filter(snapshot => snapshot?.items.has(sku));
    // Use DSIS's live override for a SKU. Otherwise prefer the latest matching catalog.
    const valid = matches.filter(s => s.time <= now && now - s.time < maxAge);
    const snapshot = valid.find(s => s.source === 'live_stock') || valid.sort((a,b) => b.time - a.time)[0];
    if (!snapshot) {
      if (!navigator.onLine) return { note: '오프라인 · 재고 문의' };
      if (!snapshots.some(Boolean)) return { note: '재고 확인 필요' };
      return { note: matches.length ? '갱신 전 · 재고 문의' : '직원에게 재고 문의' };
    }
    const { source, time, items } = snapshot;
    const item = items.get(sku);
    const note = '온라인 ' + koreanTime(time) + ' 기준';
    const sizes = new Set();
    if (item?.active === false) return { sizes, source, note, empty: '현재 온라인 주문이 어려운 색상이에요.' };
    if (!Array.isArray(item?.sizes) || !item.sizes.length) return { note: '재고 확인 필요' };
    let unavailable = 0;
    for (const size of item.sizes) {
      if (!size) continue;
      const [label, upc, available] = Array.isArray(size)
        ? [size[0], size[1], size.length === 2 ? true : size[2]]
        : [size.label, size.upc, size.avail];
      if (!/^\d{3}$/.test(label)) continue;
      if (available === false) unavailable++;
      if (available === true && /^\d{12}$/.test(upc)) sizes.add(String(label));
    }
    if (unavailable === item.sizes.length) {
      return { sizes, source, note, empty: '이 색상은 온라인 재고가 없어요. 다른 색상을 골라주세요.' };
    }
    if (!sizes.size) return { note: '재고 확인 필요' };
    return { sizes, source, note };
  }

  function updateNote(grid, message = '') {
    const info = grid.closest('.info');
    info.querySelector('.note').textContent = grid.dataset.empty || message || defaultNote;
  }

  function updateTicket(value = '') {
    for (const badge of frame.querySelectorAll('.ticket [data-size]')) {
      badge.dataset.size = value;
      badge.textContent = value;
    }
  }

  function renderStock(snapshots) {
    for (const grid of grids) {
      const { sizes, source, note, empty } = stockFor(grid.dataset.sku, snapshots);
      grid.dataset.empty = empty || '';
      if (!grid.hidden) updateNote(grid);
      grid.dataset.source = source || 'request';
      grid.querySelector('.online').textContent = note;
      for (const input of grid.querySelectorAll('input')) {
        input.disabled = !!sizes && !sizes.has(input.value);
        // If the chosen size is no longer offered, return to the same color
        // and angle without showing a disabled size on the staff screen.
        if (input.checked && input.disabled) {
          const [id, index] = grid.dataset.v.split('-');
          byId('show').checked = false;
          byId(id + '-color-' + index).checked = true;
          updateTicket();
          updateNote(grid, '재고가 바뀌었어요. 사이즈를 다시 골라주세요.');
        }
        input.setAttribute('aria-disabled', String(input.disabled));
        const label = input.nextElementSibling;
        label.tabIndex = input.disabled ? -1 : 0;
        label.setAttribute('aria-disabled', String(input.disabled));
      }
    }
  }

  let generation = 0, expireTimer;
  function applySnapshots(snapshots) {
    clearTimeout(expireTimer);
    renderStock(snapshots);
    const now = Date.now();
    const deadlines = snapshots.filter(Boolean).map(s => s.time + maxAge).filter(t => t > now && t <= now + maxAge);
    if (deadlines.length) expireTimer = setTimeout(() => applySnapshots(snapshots), Math.min(...deadlines) - now);
  }

  async function syncStock() {
    const token = ++generation;
    const snapshots = navigator.onLine && location.protocol !== 'file:'
      ? await Promise.all(sources.map(readStock)) : [];
    if (token !== generation) return;
    applySnapshots(snapshots);
    document.documentElement.dataset.stock = 'ready';
  }
  renderStock([]);
  syncStock();
  addEventListener('offline', syncStock);
  addEventListener('online', syncStock);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) syncStock(); });
  setInterval(() => { if (!document.hidden) syncStock(); }, refreshEvery);

  // One source of truth per color for photography, visible SKU, sizes and staff handoff.
  for (const image of document.images) image.draggable = false;
  const images = [...frame.querySelectorAll('img[data-image]')];
  function refresh(id,vi,animate){
    shades[id]=vi;
    const info = frame.querySelector('.info.' + id);
    const swatches = info.querySelectorAll('.swatch');
    const sku = swatches[vi].dataset.sku;
    const photo = frame.querySelector('.photo.' + id);
    for (const element of [info, photo, frame.querySelector('.proof img.' + id)]) {
      element.classList.toggle('alternate', vi > 0);
    }
    for (const element of frame.querySelectorAll('[data-v^="' + id + '-"]')) {
      element.hidden = element.dataset.v !== id + '-' + vi;
    }
    updateNote(info.querySelector('.sizes:not([hidden])'));
    for (const img of images) {
      const key = img.dataset.image;
      if (key.slice(0,-1) !== id) continue;
      const n = key.slice(-1);
      const path = 'images/' + sku + '-' + n + '.jpg';
      if (img.getAttribute('src') !== path) img.src = path;
      img.dataset.sku = sku;
      const alt = sku + ' 제품 사진 ' + n;
      if (img.alt) img.alt = alt;
      if (img.closest('.thumbs')) byId(id + '-pic-' + n).setAttribute('aria-label', alt);
    }
    swatches.forEach((b,i)=>{b.setAttribute('aria-pressed',String(i===vi));b.disabled=i===vi});
    if(animate&&!reduced.matches){
      photo.querySelector('.arrival').animate([{opacity:.68,transform:'scale(1.022)'},{opacity:1,transform:'scale(1)'}],{duration:410,easing:'cubic-bezier(.22,1,.36,1)'});
    }
  }
  function resetVariants(){
    for(const id of list)refresh(id,0,false);
    drag=null;activeIndex=0;snap();
  }
  resetVariants();
  function selectShade(id,vi){
    const track=frame.querySelector('.photo.'+id+' .track');
    track.style.transition='none';
    byId(id+'-pic-1').checked=true;
    refresh(id,vi,true);
    void track.offsetWidth;
    track.style.transition='';
  }
  frame.addEventListener('click',e=>{
    const sw=e.target.closest('.swatch');
    if(sw&&!sw.disabled)byId(sw.dataset.target).click();
  });
  frame.addEventListener('change',e=>{
    const t=e.target;
    if (t.matches('[name=view]')) {
      updateTicket(t.matches('.sizes input') ? t.value : '');
      if (t === home) return frame.reset();
      updateNote(frame.querySelector('.info.' + detail() + ' .sizes:not([hidden])'));
    }
    if(list.includes(t.id)){
      activeIndex=list.indexOf(t.id);
      run();
      if(shades[t.id]!==0)selectShade(t.id,0);
    }
    if(t.matches('.colors input')){
      const [id,idx]=t.dataset.selected.split('-');
      selectShade(id,Number(idx));
    }
  });
  models.addEventListener('pointerdown',e=>{
    const b=e.target.closest('label');
    if(!e.isPrimary||e.button!==0)return;
    const i=b?list.indexOf(b.htmlFor):activeIndex;
    drag={x:e.clientX,pointer:e.pointerId,start:i,at:i,moving:false};
    run();
  });
  addEventListener('pointermove',e=>{
    if(!drag||drag.pointer!==e.pointerId)return;
    const delta=e.clientX-drag.x;
    if(!drag.moving&&Math.abs(delta)<10)return;
    if(!drag.moving)models.setPointerCapture(e.pointerId);
    drag.moving=true;
    drag.at=clamp(drag.start+delta/(models.clientWidth/3),0,2);
    run();
  });
  function releaseLens(e){
    if(!drag||drag.pointer!==e.pointerId)return;
    const i=Math.round(drag.at);
    if(e.type==='pointerup'&&drag.moving&&activeIndex!==i)byId(list[i]).click();
    drag=null;run();
  }
  addEventListener('pointerup',releaseLens);
  addEventListener('pointercancel',releaseLens);
  reduced.addEventListener?.('change',snap);

  const timeout = 30000;
  let last = Date.now(), timer, touch;
  function idle() {
    if (home.checked) return;
    const remaining = last + timeout - Date.now();
    if (remaining <= 0) frame.reset();
    else { clearTimeout(timer); timer = setTimeout(idle, remaining); }
  }
  const active = () => {
    last = Date.now();
    clearTimeout(timer);
    timer = setTimeout(idle, timeout);
  };
  ['pointerdown','pointerup','keydown','change','wheel'].forEach(event => {
    document.addEventListener(event, active, {passive:true, capture:true});
  });
  document.addEventListener('visibilitychange', () => {if (!document.hidden) idle()});
  window.addEventListener('pageshow', idle);
  frame.addEventListener('reset', () => {
    clearTimeout(timer);
    touch = null;
    replay.checked = !replay.checked;
    resetVariants();
    updateTicket();
  });
  const angle = id => {
    const current = frame.querySelector('[name='+id+'-pic]:checked');
    if (current) return +current.value;
    const clock = frame.querySelector('.photo.'+id+' .clock');
    const offset = parseFloat(getComputedStyle(clock).getPropertyValue('--offset')) || 0;
    return 1 + (Math.round(Math.abs(offset)/100) % 4);
  };
  frame.addEventListener('change', e => {
    if (!list.includes(e.target.id)) return;
    const id = e.target.id;
    const track = frame.querySelector('.photo.'+id+' .track');
    const n = angle(id);
    const loop = getComputedStyle(track).getPropertyValue('--offset').trim() === '-400%';
    if (loop) track.style.transition = 'none';
    byId(id+'-pic-'+n).checked = true;
    if (loop) { void track.offsetWidth; track.style.transition = ''; }
  });
  frame.addEventListener('pointerdown', e => {
    const photo = e.target.closest('.photo');
    if (!photo || home.checked || byId('show').checked || !e.isPrimary || e.button !== 0) return;
    const id = detail();
    if (!photo.classList.contains(id)) return;
    touch = {id, x:e.clientX, y:e.clientY, pointer:e.pointerId};
    photo.setPointerCapture(e.pointerId);
  });
  frame.addEventListener('pointercancel', () => touch = null);
  frame.addEventListener('pointerup', e => {
    if (!touch || touch.pointer !== e.pointerId) return;
    const {id,x,y} = touch;
    touch = null;
    if (id !== detail() || byId('show').checked) return;
    const dx = e.clientX - x, dy = e.clientY - y;
    const tap = Math.hypot(dx,dy) < 12;
    if (!tap && (Math.abs(dx) < 26 || Math.abs(dx) < Math.abs(dy))) return;
    const direction = tap || dx < 0 ? 1 : -1;
    byId(id+'-pic-'+((angle(id)+direction+3)%4+1)).click();
  });
  const embedded = window.parent !== window;
  function notifyHost(action) {
    if (embedded && location.origin !== 'null') parent.postMessage({ type: 'dsis:lookbook:' + action }, location.origin);
  }
  addEventListener('message', event => {
    if (!embedded || event.source !== parent || event.origin !== location.origin) return;
    if (event.data?.type === 'dsis:lookbook:reset') frame.reset();
  });
  function exitLookbook() {
    if (embedded) notifyHost('exit');
    else location.replace('../index.html');
  }
  byId('exit-lookbook').addEventListener('click', exitLookbook);
  addEventListener('keydown', e => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.isComposing) return;
    if (e.key === 'Escape' || (e.key.length === 1 && e.key !== ' ')) {
      e.preventDefault();
      exitLookbook();
    } else if (e.key.startsWith('Arrow') && e.target.matches('[name=view],.sizes label,.models label')) {
      // Radio inputs share a view group to clear size on color change.
      // Arrow keys should stay inside the current visible control group.
      e.preventDefault();
      const step = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1;
      if (e.target.closest('.sizes')) {
        const choices = [...e.target.closest('.sizes').querySelectorAll('input:enabled')];
        const index = choices.indexOf(e.target.control || e.target);
        const option = choices[(index + step + choices.length) % choices.length];
        if (!option) return;
        option.click();
        option.nextElementSibling.focus({preventScroll:true});
      } else {
        const index = (activeIndex + step + list.length) % list.length;
        byId(list[index]).click();
        models.querySelector('[for=' + list[index] + ']').focus({preventScroll:true});
      }
    } else if (e.target.matches('label[role=button]') && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      if (e.target.control?.disabled || (e.target.closest('.models') && e.target.htmlFor === detail())) return;
      e.target.click();
      if (e.target.closest('.sizes')) e.target.focus({preventScroll:true});
    }
  });

  // Show the host only when both hero shots and the stylesheet are usable.
  function requireImage(img) {
    if (img.complete) return img.naturalWidth ? Promise.resolve() : Promise.reject();
    return new Promise((resolve, reject) => {
      img.addEventListener('load', resolve, {once:true});
      img.addEventListener('error', reject, {once:true});
    });
  }
  // Keep the original DSIS slides available if a photo is absent after a partial deployment.
  frame.addEventListener('error', e => {
    if (e.target instanceof HTMLImageElement) notifyHost('error');
  }, true);
  const heroes = frame.querySelectorAll('.photo.p .still:first-child img,.photo.air .still:first-child img');
  const brokenImage = [...document.images].some(img => img.complete && !img.naturalWidth);
  const cssReady = getComputedStyle(document.documentElement).getPropertyValue('--dsis-lookbook').trim() === 'ready';
  if (!cssReady || heroes.length !== 2 || brokenImage) {
    notifyHost('error');
  } else {
    Promise.all([...heroes].map(requireImage)).then(() => notifyHost('ready'), () => notifyHost('error'));
  }
})();
