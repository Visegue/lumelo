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
    else location.assign(endpoint);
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
  const info = element('p','Välj en MP3 för att starta kulbanan. Kräver Suno en kredit avbryts importen.');
  const status = element('output');
  status.setAttribute('aria-live','polite');
  const list = element('ol');
  const controls = element('footer');
  const first = button('Första sidan',()=>request('first'));
  const next = button('Nästa sida',()=>request('next'));
  const retry = button('Uppdatera',()=>request('list'));
  const logout = button('Koppla från',()=>request('logout'),'');
  const login = button('Anslut Suno',()=>location.assign(endpoint),'primary');
  controls.append(first,next,retry,logout,login);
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
  function showLibrary() {
    closeMenus();
    clearList();
    dialog.showModal();
    return request('list');
  }
  function render(data) {
    clearList();
    connection(true);
    first.hidden = !data.page;
    next.hidden = !data.next;
    status.textContent = data.songs.length ? '' : 'Inga låtar på den här sidan.';
    for (const song of data.songs) {
      const row = element('li');
      const play = button('Spela MP3',()=>request('audio',song),'primary');
      play.setAttribute('aria-label','Spela '+song.title);
      row.append(element('strong',song.title),play);
      list.append(row);
    }
    list.scrollTop = 0;
  }
  async function request(action,song) {
    if (active) return;
    const controller = active = new AbortController();
    const id = loading;
    const busy = value=>{
      for (const item of dialog.querySelectorAll('button')) if (item !== close) item.disabled = value;
    };
    busy(true);
    logout.hidden = !connected;
    status.textContent = song ? 'Kontrollerar och hämtar MP3 …' :
      action === 'logout' ? 'Kopplar från …' : 'Hämtar låtar …';
    try {
      if (song) initAudio();
      const query = new URLSearchParams({action});
      if (song) query.set('ref',song.ref);
      const response = await fetch(endpoint+'?'+query,{
        method:'POST',mode:'same-origin',credentials:'same-origin',redirect:'error',
        referrerPolicy:'same-origin',cache:'no-store',signal:controller.signal,
      });
      const audioFile = song && response.ok && response.headers.get('content-type') === 'audio/mpeg';
      const result = audioFile ? await response.blob() : await response.json();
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
      } else if (audioFile) {
        if (id !== loading || !result.size || result.size > 32*1024*1024) throw Error();
        dialog.close();
        await load(new File([result],song.title+'.mp3',{type:'audio/mpeg'}));
      } else {
        render(result);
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
  if (location.hash === '#suno') {
    history.replaceState(null,'',location.pathname);
    connection(true);
    showLibrary();
  }
}
