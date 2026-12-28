"""Frivilligt webbläsartest med Playwright och Chromium."""
import io
import math
import shutil
import sys
import wave
from pathlib import Path
from playwright.sync_api import sync_playwright, expect


def fixtures():
    audio = io.BytesIO()
    with wave.open(audio, 'wb') as out:
        out.setparams((1, 1, 8000, 0, 'NONE', ''))
        out.writeframes(bytes(int(128 + 100 * math.sin(i * .35) *
                                 math.exp(-(i % 4000) / 500)) for i in range(96000)))
    note = bytes([0, 144, 60, 90, 96, 128, 60, 0])
    events = note * 8 + bytes.fromhex('00 ff 51 03 0b 71 b0') + note * 8 + bytes.fromhex('00 ff 2f 00')
    midi = b'MThd' + bytes.fromhex('00000006 0000 0001 0060') + b'MTrk' + len(events).to_bytes(4, 'big') + events
    return [dict(name='Puls.wav', mimeType='audio/wav', buffer=audio.getvalue()),
            dict(name='Klocka.mid', mimeType='audio/midi', buffer=midi)]


with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which('chromium'))
    page = browser.new_page(service_workers='block')
    blocked = []

    def local(route):
        if route.request.url.startswith(('file:', 'http://127.0.0.1:3000/')):
            route.continue_()
        else:
            blocked.append(route.request.url)
            route.abort()

    page.route('**/*', local)
    probe = """window.starts = [];
      const start = AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start = function(...args) {
        start.apply(this,args);
        starts.push(this.buffer.duration);
      }"""
    if len(sys.argv) > 1:
        page.add_init_script("(() => {" + probe + "})()")
        page.goto(sys.argv[1])
    else:
        page.context.set_offline(True)
        page.evaluate("() => {" + probe + "}")
        page.set_content(Path("index.html").read_text())
    page.click('#play')
    page.click('[aria-controls=library]')
    expect(page.locator('#emptyLibrary')).to_be_visible()
    files = fixtures()
    with page.expect_file_chooser() as picker:
        page.click('#addSongs')
    picker.value.set_files(files)
    # Playwright saknar en knapp för operativsystemets Avbryt.
    with page.expect_file_chooser():
        page.click('#addSongs')
    page.dispatch_event('#imports', 'cancel')
    before = float(page.input_value('#seek'))
    page.wait_for_function("t => document.querySelector('#seek').valueAsNumber > t", arg=before)
    rows = page.locator('#songs button')
    expect(rows).to_have_count(2)
    expect(page.locator('#title')).to_have_text('Stjärnfall')
    assert len(page.evaluate('starts')) == 1
    for i, title in enumerate(('Puls', 'Klocka')):
        rows.nth(i).click()
        expect(page.locator('#title')).to_have_text(title)
        expect(rows.nth(i)).to_have_attribute('aria-current', 'true')
        expect(page.locator('#songs [aria-current=true]')).to_have_count(1)
        expect(rows.nth(i)).to_contain_text(['BPM', 'varierande tempo'][i])
        expect(page.locator('#description')).to_contain_text(['24 träffar', '16 träffar'][i])
        print(rows.nth(i).inner_text(), page.evaluate('starts'))
    assert page.evaluate('starts.slice(1)') == [12, 10]
    page.click('#libraryClose')
    expect(page.locator('#library')).to_be_hidden()
    page.wait_for_function("document.querySelector('#seek').valueAsNumber > 0.5")
    expect(page.locator('#play')).to_have_attribute('aria-label', 'Pausa')
    page.click('#meta')
    page.select_option('#follow', 'midi0')
    page.select_option('#follow', 'rhythm')
    page.select_option('#follow', 'melody')
    page.set_input_files('#guide', files[1])
    expect(page.locator('#follow')).to_have_value('guide')
    page.set_input_files('#file', files[0])
    expect(page.locator('#title')).to_have_text('Puls')
    page.evaluate("""() => {
      const transfer = new DataTransfer();
      transfer.items.add(document.querySelector('#guide').files[0]);
      window.dispatchEvent(new DragEvent('drop', {dataTransfer:transfer}));
    }""")
    expect(page.locator('#title')).to_have_text('Klocka')
    assert not blocked
    browser.close()
