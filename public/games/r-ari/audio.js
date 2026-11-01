/** Original real-time score. No audio network requests or copyrighted samples. */
export class Sound{
  constructor(){this.ctx=null;this.enabled=false;this.music=null;this.step=0;this.paused=false;}
  async enable(value=true){
    if(!this.ctx){const Context=window.AudioContext||window.webkitAudioContext;if(!Context)return false;this.ctx=new Context();this.bus=this.ctx.createGain();this.bus.gain.value=.24;const limiter=this.ctx.createDynamicsCompressor();limiter.threshold.value=-12;limiter.ratio.value=8;this.bus.connect(limiter);limiter.connect(this.ctx.destination);}
    this.enabled=value;if(value){await this.ctx.resume();if(!this.music)this.music=setInterval(()=>this.loop(),265);}else{clearInterval(this.music);this.music=null;}
    this.bus.gain.setTargetAtTime(value?.24:0,this.ctx.currentTime,.04);return value;
  }
  tone(f,d=.12,kind='sine',volume=.2,delay=0,to=0){
    if(!this.enabled||!this.ctx||this.ctx.state!=='running')return;
    const t=this.ctx.currentTime+delay,o=this.ctx.createOscillator(),g=this.ctx.createGain();o.type=kind;o.frequency.setValueAtTime(f,t);if(to)o.frequency.exponentialRampToValueAtTime(Math.max(18,to),t+d);
    g.gain.setValueAtTime(.00001,t);g.gain.linearRampToValueAtTime(volume,t+.006);g.gain.exponentialRampToValueAtTime(.00001,t+d);o.connect(g);g.connect(this.bus);o.onended=()=>{o.disconnect();g.disconnect();};o.start(t);o.stop(t+d+.03);
  }
  noise(d=.2,volume=.15,frequency=2200){
    if(!this.enabled||!this.ctx||this.ctx.state!=='running')return;
    const ctx=this.ctx,b=ctx.createBuffer(1,Math.floor(ctx.sampleRate*d),ctx.sampleRate),a=b.getChannelData(0);for(let i=0;i<a.length;i++)a[i]=(Math.random()*2-1)*Math.pow(1-i/a.length,2);
    const n=ctx.createBufferSource(),filter=ctx.createBiquadFilter(),g=ctx.createGain();n.buffer=b;filter.type='lowpass';filter.frequency.value=frequency;g.gain.value=volume;n.connect(filter);filter.connect(g);g.connect(this.bus);n.onended=()=>{n.disconnect();filter.disconnect();g.disconnect();};n.start();
  }
  loop(){
    if(!this.enabled||this.paused||document.hidden)return;
    const n=[130.81,196,164.81,196,130.81,220,196,164.81,146.83,196,164.81,261.63,220,196,164.81,196][this.step%16];
    this.tone(n,.35,'triangle',.035);if(this.step%2===0)this.tone(n*4,.28,'sine',.018,.02);if(this.step%4===0)this.tone(92,.17,'sine',.19,0,34);if(this.step%4===2)this.noise(.07,.025,7000);this.step++;
  }
  fx(type,event={}){
    type=({shot:'rotate',swap:'hold',impact:'lock',pull:'turn',charged:'win',power:'level',lost:'end',won:'win',life:'level'})[type]||type;
    if(type==='turn')this.tone(160,.04,'triangle',.12,0,90);
    if(type==='rotate'){this.tone(370,.08,'sine',.12,0,680);this.tone(740,.07,'sine',.06,.025);}
    if(type==='hold'){this.tone(490,.1,'triangle',.12);this.tone(655,.12,'triangle',.12,.05);}
    if(type==='lock'){this.tone(90,.13,'sine',.32,0,35);this.noise(.06,.08,1200);}
    if(type==='drop'){this.tone(740,.14,'triangle',.12,0,90);this.noise(.18,.12,4000);}
    if(type==='clear'){
      const root=220*Math.pow(1.05946,Math.min(12,(event.combo||0)*2));[1,1.25,1.5,2,2.5,3].slice(0,Math.min(6,3+event.count)).forEach((n,i)=>this.tone(root*n,.48,'triangle',.18,i*.04));
      this.tone(70,.5,'sine',.38,0,32);this.noise(.32,.13,6200);if(event.count===4)this.tone(1760,.7,'sine',.16,.12);
    }
    if(type==='level')for(let i=0;i<5;i++)this.tone([440,554,659,880,1108][i],.45,'sine',.14,i*.075);
    if(type==='end')for(let i=0;i<4;i++)this.tone([440,330,220,110][i],.6,'triangle',.17,i*.14);
    if(type==='win')for(let i=0;i<6;i++)this.tone([330,440,554,659,880,1108][i],.65,'triangle',.18,i*.1);
  }
  suspend(){this.paused=true;if(this.ctx?.state==='running')this.ctx.suspend();}
  async resume(){this.paused=false;if(this.enabled&&this.ctx?.state==='suspended')await this.ctx.resume();}
}
