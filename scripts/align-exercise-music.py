"""Retain the Sound original; align its detected quarter-note attacks to a 96 BPM grid.
Run from the repository root. Standard-library only. No music is composed here.
"""
import array
import bisect
import json
import math
from pathlib import Path
import wave

source = Path('assets/audio/exercise-original.wav')
target = Path('apps/desktop/public/exercise/groove.wav')
with wave.open(str(source), 'rb') as wav:
    rate, channels = wav.getframerate(), wav.getnchannels()
    assert wav.getsampwidth() == 2 and channels == 2
    samples = array.array('h', wav.readframes(wav.getnframes()))
hop = rate // 100
energy = []
for start in range(0, len(samples), hop * channels):
    block = samples[start:start + hop * channels]
    energy.append(math.sqrt(sum(x*x for x in block) / len(block)))
flux = [max(0, energy[i] - sum(energy[max(0,i-4):i])/max(1,min(4,i))) for i in range(len(energy))]
grid = [i * .625 for i in range(65)]
anchors = [0.0]
for beat in grid[1:-1]:
    expected = round(beat * 100)
    nearest = max(range(max(0,expected-8),min(len(flux),expected+9)), key=lambda i: flux[i])
    anchors.append(nearest / 100)
anchors.append(40.0)
out = array.array('h')
for frame in range(40 * 24000):
    t = frame / 24000
    beat = min(63, bisect.bisect_right(grid, t)-1)
    original = anchors[beat] + (t-grid[beat])/.625*(anchors[beat+1]-anchors[beat])
    position = original * rate
    index = min(len(samples)//2-2, int(position))
    frac = position-index
    value = ((samples[index*2]+samples[index*2+1])*(1-frac)+(samples[index*2+2]+samples[index*2+3])*frac)/2
    # A short seam fade at the configured segment boundaries keeps looping click-free.
    distance = min(abs(t-edge) for edge in (0,10,20,40))
    out.append(round(value * min(1, distance/.005)))
with wave.open(str(target), 'wb') as wav:
    wav.setparams((1,2,24000,0,'NONE','not compressed'))
    wav.writeframes(out.tobytes())
Path('assets/audio/exercise-grid.json').write_text(json.dumps({
    'bpm':96,'duration':40,'sampleRate':24000,'source':source.as_posix(),
    'sourceAttacks':anchors,'targetGrid':grid,'seamFadeSeconds':.005,
    'maxOriginalAttackOffsetMs':round(max(abs(a-b) for a,b in zip(anchors,grid))*1000,2),
},indent=2)+'\n',encoding='utf8',newline='\n')
print(f'{target}: {target.stat().st_size} bytes, {len(out)/24000}s')
