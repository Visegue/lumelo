// Ingår bara i grenens förhandsvisning, i samma skript som spelaren.
{
  const endpoint = '/api/suno';
  function element(tag,text) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    return node;
  }
  function button(text,click,style='glass') {
    const node = element('button',text);
    node.className = style;
    node.onclick = click;
    return node;
  }
  const open = button('Suno',()=>{
    if (connected) showLibrary();
    else showOptions();
  });
  open.id = 'suno';
  $('choose').after(open);
  const label = element('span');
  open.prepend(label);
  let connected = false;
  function connection(on) {
    connected = on;
    label.textContent = on ? 'Mitt ' : 'Anslut ';
    open.title = open.textContent;
    open.setAttribute('aria-label',open.title);
  }
  connection(false);

  const dialog = element('dialog');
  dialog.id = 'sunoLibrary';
  dialog.setAttribute('aria-labelledby','sunoHeading');
  const top = element('div');
  const heading = element('h2','Ditt Suno-bibliotek');
  heading.id = 'sunoHeading';
  const close = button('Stäng',()=>dialog.close());
  top.append(heading,close);
  const info = element('p');
  function chooseFile(panel) {
    const input = element('input');
    input.type = 'file';
    input.accept = $('file').accept;
    input.onchange = ()=>{
      if (!input.files.length || !panel.open) return;
      panel.close();
      load(input.files[0],false,false);
    };
    return button('Välj egen ljudfil',()=>input.click());
  }
  const status = element('output');
  status.setAttribute('aria-live','polite');
  const list = element('ol');
  const controls = element('footer');
  const first = button('Första sidan',()=>request('first'));
  const next = button('Nästa sida',()=>request('next'));
  const retry = button('Uppdatera',()=>request('list'));
  const logout = button('Koppla från',()=>request('logout'),'');
  const login = button('Anslut Suno',()=>location.assign(endpoint),'primary');
  controls.append(chooseFile(dialog),first,next,retry,logout,login);
  dialog.append(top,info,status,list,controls);
  document.body.append(dialog);
  dialog.onkeydown = event=>event.stopPropagation();
  let active;
  function clearList() {
    list.replaceChildren();
    next.hidden = first.hidden = retry.hidden = login.hidden = true;
  }
  dialog.onclose = ()=>{
    active?.abort();
    active = undefined;
    clearList();
    wake();
  };
  // Länkläget går direkt till Sunos spelare utan OAuth eller serveranrop.
  function showOptions() {
    closeMenus();
    const options = element('dialog');
    options.id = 'sunoOptions';
    options.setAttribute('aria-label','Lyssna med Suno');
    const heading = element('h2','Lyssna med Suno');
    const help = element('p','För automatisk synk behöver Lumelo ljudet. Anslut ditt bibliotek med MP3-åtkomst eller välj en fil på enheten.');
    const input = element('input');
    input.type = 'url';
    input.placeholder = 'https://suno.com/song/…';
    input.setAttribute('aria-label','Låtlänk från Suno');
    input.autocomplete = 'off';
    const error = element('output');
    error.setAttribute('aria-live','polite');
    function useLink() {
      let clip;
      try {
        const url = new URL(input.value.trim());
        if (url.origin === 'https://suno.com' && !url.username && !url.password) {
          clip = /^\/song\/([\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12})\/?$/i.exec(url.pathname)?.[1];
        }
      } catch {}
      if (!clip) {
        error.textContent = 'Öppna låten hos Suno och kopiera hela adressen som börjar med https://suno.com/song/.';
        input.focus();
        return;
      }
      options.close();
      showStream({clip,timing:{}},'Låtlänk');
    }
    options.onkeydown = event=>{
      event.stopPropagation();
      if (event.target === input && event.key === 'Enter') useLink();
    };
    const actions = element('footer');
    actions.append(button('Lyssna via länk',useLink),button('Stäng',()=>options.close()));
    const library = element('footer');
    library.append(button('Anslut Suno',()=>location.assign(endpoint),'primary'),chooseFile(options));
    const manual = element('p','Med en låtlänk spelar Suno musiken och du styr kulan manuellt.');
    options.append(heading,help,library,manual,input,error,actions);
    document.body.append(options);
    options.onclose = ()=>options.remove();
    options.showModal();
  }
  function showLibrary() {
    closeMenus();
    clearList();
    info.textContent = '';
    dialog.showModal();
    return request('list');
  }
  function showSongs(data) {
    clearList();
    connection(true);
    info.textContent = data.sync
      ? 'Synka analyserar låtens MP3 på din enhet. Tryck sedan på Spela. Lyssna öppnar Sunos spelare med separat kulstyrning.'
      : 'Lyssna öppnar Sunos spelare med separat kulstyrning. För automatisk synk kan du välja en egen ljudfil.';
    first.hidden = !data.page;
    next.hidden = !data.next;
    status.textContent = data.songs.length ? '' : 'Inga låtar på den här sidan.';
    for (const song of data.songs) {
      const row = element('li');
      const actions = element('div');
      if (data.sync) {
        const sync = button('Synka',()=>request('audio',song),'primary');
        sync.setAttribute('aria-label','Synka '+song.title);
        actions.append(sync);
      }
      const play = button('Lyssna',()=>request('play',song));
      play.setAttribute('aria-label','Lyssna på '+song.title);
      actions.append(play);
      row.append(element('strong',song.title),actions);
      list.append(row);
    }
    list.scrollTop = 0;
  }
  async function request(action,song) {
    if (active) return;
    const controller = active = new AbortController();
    if (action === 'audio') {
      loading++;
      cancelJob();
      $('message').hidden = true;
    }
    const id = loading;
    const busy = value=>{
      for (const item of dialog.querySelectorAll('button')) if (item !== close) item.disabled = value;
    };
    busy(true);
    logout.hidden = !connected;
    status.textContent = action === 'audio' ? 'Hämtar MP3 för analys …' : song ? 'Söker efter taktslag …' :
      action === 'logout' ? 'Kopplar från …' : 'Hämtar låtar …';
    try {
      if (action === 'audio') {
        stop();
      }
      const query = new URLSearchParams({action});
      if (song) query.set('ref',song.ref);
      const response = await fetch(endpoint+'?'+query,{
        method:'POST',mode:'same-origin',credentials:'same-origin',redirect:'error',
        referrerPolicy:'same-origin',cache:'no-store',signal:controller.signal,
      });
      if (action === 'audio' && response.ok) {
        if (response.headers.get('content-type')?.split(';')[0] !== 'audio/mpeg') throw Error();
        const bytes = await response.arrayBuffer();
        if (controller.signal.aborted || !dialog.open || id !== loading) return;
        dialog.close();
        load(new File([bytes],song.title+'.mp3',{type:'audio/mpeg'}),false,false);
        return;
      }
      const result = await response.json();
      if (controller.signal.aborted || !dialog.open) return;
      if (response.status === 401) {
        clearList();
        connection(false);
        login.hidden = false;
        logout.hidden = true;
        status.textContent = 'Sessionen har gått ut. Anslut igen.';
      } else if (!response.ok) {
        retry.hidden = false;
        status.textContent = result.error;
      } else if (action === 'logout') {
        connection(false);
        dialog.close();
        notify(result.failed ? 'Frånkopplad här. Kontrollera åtkomsten hos Suno.' : 'Suno är frånkopplat.');
      } else if (song) {
        if (id !== loading) return;
        dialog.close();
        showStream(result,song.title);
      } else {
        showSongs(result);
      }
    } catch {
      if (controller.signal.aborted) return;
      status.textContent = 'Kunde inte slutföra anropet. Försök igen.';
      retry.hidden = false;
    } finally {
      if (active === controller) {
        busy(false);
        active = undefined;
      }
    }
  }
  function showStream({clip,timing},title) {
    if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(clip)) return;
    loading++;
    cancelJob();
    stop();
    $('message').hidden = true;
    const panel = element('dialog');
    panel.id = 'sunoStream';
    panel.setAttribute('aria-label','Suno · '+title);
    const player = element('iframe');
    player.title = 'Spela '+title+' hos Suno';
    player.referrerPolicy = 'no-referrer';
    player.allow = 'encrypted-media https://suno.com; autoplay https://suno.com';
    player.src = 'https://suno.com/embed/'+clip;
    const row = element('footer');
    const hint = element('p');
    const elapsed = element('output');
    const timed = !!timing.beats;
    let course = timed ? buildCourse(timing.beats,timing.heights,'pulse') : null;
    let offset = 0, startTime, animation, taps = [];
    const now = ()=>performance.now()/1000;
    const time = ()=>offset + (startTime == null ? 0 : now()-startTime);
    const toggleBall = button('Starta kulan',()=>{
      if (startTime == null) {
        if (offset >= course.at(-1).time) offset = 0;
        startTime = now();
      } else {
        offset = time();
        startTime = undefined;
      }
      paint();
    },'primary');
    const tap = button(timed?'Synka slag':'Tryck i takt',()=>{
      const stamp = now();
      if (timed) {
        const pos = time();
        const i = lastKey(course,pos);
        const before = course[i], after = course[i+1];
        offset = !before || (after && after.time-pos < pos-before.time) ? after.time : before.time;
      } else {
        const interval = stamp-taps.at(-1);
        if (interval < .18) return;
        if (interval > 2) taps = [];
        taps.push(stamp);
        if (taps.length > 8) taps.shift();
        if (taps.length < 2) {
          hint.textContent = 'Tryck igen på nästa slag.';
          return;
        }
        const step = (stamp-taps[0])/(taps.length-1);
        const beats = Array.from({length:Math.ceil(900/step)},(_,i)=>i*step);
        course = buildCourse(beats,[1,.45,.6,.45],'pulse');
        hint.textContent = 'Manuell takt · '+Math.round(60/step)+' BPM. Tryck fler gånger för att finjustera.';
        offset = 0;
      }
      startTime = stamp;
      paint();
    },timed?'glass':'primary');
    const reset = button('Nollställ kulan',()=>{
      offset = 0;
      startTime = undefined;
      taps = [];
      if (!timed) {
        course = null;
        hint.textContent = 'Tryck i takt med musiken igen.';
      }
      paint();
    });
    const exit = button('Stäng',()=>panel.close());
    const back = button(connected?'Låtlista':'Byt låt',()=>panel.close('back'));
    const link = element('a','Öppna hos Suno');
    link.href = 'https://suno.com/song/'+clip;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    hint.textContent = timed
      ? 'Separat styrning. Starta musiken och kulan var för sig. Synka slag flyttar kulan till närmaste slag.'
      : 'Manuell takt. Tryck på varje slag för att uppskatta tempot. Välj en ljudfil för automatisk synk. '+(timing.code || '');
    row.append(chooseFile(panel),toggleBall,tap,elapsed,reset,back,exit);
    panel.append(player,hint,row,link);
    document.body.append(panel);
    document.body.classList.add('sunoPlaying');
    panel.onkeydown = event=>event.stopPropagation();
    panel.onclose = ()=>{
      cancelAnimationFrame(animation);
      window.removeEventListener('resize',paint);
      panel.remove();
      document.body.classList.remove('sunoPlaying');
      draw();
      wake();
      if (panel.returnValue === 'back') {
        if (connected) showLibrary();
        else showOptions();
      }
    };
    function paint() {
      cancelAnimationFrame(animation);
      toggleBall.hidden = reset.hidden = elapsed.hidden = !course;
      const stage = Math.max(120,panel.getBoundingClientRect().top);
      if (!course) { render(0,track.course,stage); return; }
      const pos = time();
      const end = course.at(-1).time;
      if (pos >= end) {
        startTime = undefined;
        offset = end;
      }
      const running = startTime != null;
      const label = running ? 'Pausa kulan' : offset && offset < end ? 'Fortsätt' : 'Starta kulan';
      if (toggleBall.textContent !== label) toggleBall.textContent = label;
      const stamp = clock(Math.min(pos,end));
      if (elapsed.textContent !== stamp) elapsed.textContent = stamp;
      render(Math.min(pos,end),course,stage);
      if (running) animation = requestAnimationFrame(paint);
    }
    window.addEventListener('resize',paint);
    panel.showModal();
    paint();
  }
  if (location.hash === '#suno') {
    history.replaceState(null,'',location.pathname);
    connection(true);
    showLibrary();
  }
}
