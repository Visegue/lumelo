// Endast på feat/suno. Läs aldrig in ett tidigare konto vid start.
{
  const logout = document.createElement('button');
  logout.className = 'glass';
  logout.textContent = 'Koppla från Suno';
  logout.title = 'Suno är pausat. Rensa sessionen på den här domänen.';
  const notice = document.createElement('small');
  notice.textContent = 'Suno är pausat. Frånkoppling rensar bara sessionen här.';
  $('settings').append(notice,logout);
  logout.onclick = async ()=>{
    logout.disabled = true;
    try {
      const response = await fetch('/api/suno?action=logout',{
        method:'POST',mode:'same-origin',redirect:'error',signal:AbortSignal.timeout(10000),
      });
      if (!response.ok || !(await response.json()).disconnected) throw new Error();
      notify('Frånkopplad här. Kontrollera åtkomsten hos Suno.');
    } catch {
      notify('Kunde inte koppla från. Öppna förhandsvisningen på grendomänen och försök igen.');
    } finally {
      logout.disabled = false;
    }
  };
}
