import { shootViews, arg } from './lib/fixed-views.mjs';
await shootViews({
  views:[['ulice',50.08745,14.42095,50.08755,14.42098,.22,2.1]],
  states:[{label:'den',date:'2026-06-15',hour:14}],
  out:arg('out','test-results/skateboard'),
  async prepareView(page){
    await page.evaluate(()=>{
      const g=window.game,p=g.player.pos;
      g.rig.update=()=>{
        g.camera.position.set(p.x+1.15,p.y+.64,p.z+1.85);
        g.camera.lookAt(p.x,p.y+.45,p.z);
      };
    });
    if(process.argv.includes('--baseline')) return;
    await page.evaluate(async()=>{
      const g=window.game;
      await g.waitSim(.2); g.input.press('KeyB'); await g.waitSim(.2);
      if(!g.skateboard.motion) throw new Error('Prkno se nezapnulo');
    });
  },
});
