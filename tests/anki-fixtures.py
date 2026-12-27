from pathlib import Path
from tempfile import TemporaryDirectory
from anki.collection import Collection, ExportAnkiPackageOptions
from importlib.metadata import version
print('Anki',version('anki'))
out = Path('build').resolve()
out.mkdir(exist_ok=True)
with TemporaryDirectory() as tmp:
    col = Collection(str(Path(tmp)/'collection.anki2'))
    from io import BytesIO
    import wave
    sound = BytesIO()
    with wave.open(sound, 'wb') as wav:
        wav.setparams((1,1,8000,0,'NONE','NONE'))
        wav.writeframes(bytes([128])*80)
    col.media.write_data('dog.wav',sound.getvalue())
    col.media.write_data('x.png', (out.parent/'resources/images/menu_icon.png').read_bytes())
    def add(deck, model, fields):
        note = col.new_note(col.models.by_name(model))
        for i, text in enumerate(fields):
            note.fields[i] = text
        col.add_note(note, col.decks.id(deck))
    add('Travel', 'Basic', ['<b>Luna</b>', 'Moon'])
    add('Travel', 'Basic', ['<img src="x.png">','Image only'])
    add('Travel', 'Basic', ['Perro [sound:dog.wav]','Dog'])
    add('Travel::Food', 'Basic (and reversed card)', ['Pan','Bread'])
    add('Travel::Food','Cloze',['I eat {{c1::rice}}.',''])
    for legacy in (True, False):
        col.export_anki_package(out_path=str(out/('legacy.apkg' if legacy else 'modern.apkg')),
            options=ExportAnkiPackageOptions(legacy=legacy,with_media=True),limit=None)
    col.close()
