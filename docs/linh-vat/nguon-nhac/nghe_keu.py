import av, glob, sys, numpy as np
from pathlib import Path
sys.stdout.reconfigure(encoding="utf-8")
def nap(f, sr=44100):
    with av.open(str(f)) as c:
        r=av.AudioResampler(format="flt",layout="mono",rate=sr); return np.concatenate([g.to_ndarray().ravel() for x in c.decode(c.streams.audio[0]) for g in r.resample(x)])
if __name__=="__main__":
    for f in sorted(glob.glob("tai-ve/keu/*.ogg")):
        x=nap(f); n=441; e=np.sqrt(np.convolve(x**2,np.ones(n)/n,"same")[::n]); d=20*np.log10(e+1e-6); tr=max(d.max()-22,np.median(d)+6); on=d>tr
        doan=[]; i=0
        while i<len(on):
            if on[i]:
                j=i
                while j<len(on) and on[j:j+9].any(): j+=1
                if j-i>=5: doan.append((round(i/100,2),round(j/100,2),round(float(d[i:j].max()),1)))
                i=j
            else: i+=1
        print(Path(f).stem,f"{len(x)/44100:.1f}s nen {np.percentile(d,10):.0f} dB:",doan[:9])
