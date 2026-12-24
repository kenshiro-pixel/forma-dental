/**
 * FORMA / chairside anatomical study.
 * A local indexed isosurface from the same original sculpt as the Blender still.
 * No external viewer, GPU readback, tracking, CDN or prerecorded motion.
 */
const stage = document.querySelector('[data-tooth-stage]');
if (stage) mount(stage);

async function mount(stage) {
  const still = stage.querySelector('[data-tooth-fallback]');
  const choices = [...document.querySelectorAll('[data-tooth-mode]')];
  const pause = document.querySelector('[data-tooth-pause]');
  const controller = new AbortController();
  const { signal } = controller;
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const timeArg = new URLSearchParams(location.search).get('t');
  const fixedTime = timeArg !== null && Number.isFinite(Number(timeArg)) ? Math.max(0, Math.min(1e4, Number(timeArg))) : null;
  let mode = 'enamel', paused = false, motionOverride = false, inView = true, live = false, disposed = false, looping = false;
  let context, renderer, resize, intersection, environment, material, scannerMaterial, shadowMaterial, shadowTexture;
  let scene, camera, assembly, scanner, shadow, surface, T;
  let elapsed = fixedTime ?? 0, last = null, lastPaint = -Infinity, scanMix = 0;
  let drag = null, orbit = 0, easedOrbit = 0, pitchOrbit = 0, easedPitch = 0, travel = 0, easedTravel = 0;
  const canvas = document.createElement('canvas');
  canvas.dataset.toothCanvas = '';
  canvas.setAttribute('aria-hidden', 'true');
  Object.assign(canvas.style, { position:'absolute', inset:'0', width:'100%', height:'100%', display:'block', pointerEvents:'none' });
  if (getComputedStyle(stage).position === 'static') stage.style.position = 'relative';
  const originalFallbackHidden = still?.hidden ?? false;
  const drawables = new Set();
  const uniforms = { uScan:{value:0}, uSection:{value:0} };
  stage.dataset.render = 'loading';
  const suppressMotion=()=>motion.matches&&!motionOverride;
  function controls() {
    choices.forEach(button => {
      button.disabled = !live;
      button.setAttribute('aria-pressed', String(mode === button.dataset.toothMode));
    });
    if (pause) {
      pause.disabled = !live;
      pause.setAttribute('aria-pressed', String(paused || suppressMotion()));
      pause.setAttribute('aria-label', suppressMotion() ? 'Запустить вращение модели' :
        paused ? 'Возобновить движение модели' : 'Приостановить движение модели');
    }
    stage.dataset.mode = mode;
  }
  function stop() {
    if (looping) renderer.setAnimationLoop(null);
    looping = false; last = null; lastPaint = -Infinity;
  }
  function release() {
    if (disposed) return;
    disposed = true; live = false; stop();
    controller.abort(); intersection?.disconnect(); resize?.disconnect();
    for (const g of drawables) g.dispose();
    for (const res of [material, scannerMaterial, shadowMaterial, shadowTexture, environment]) res?.dispose();
    if (renderer) { renderer.dispose(); if (!renderer.getContext().isContextLost()) renderer.forceContextLoss(); }
    else context?.getExtension('WEBGL_lose_context')?.loseContext();
    canvas.remove();
  }
  function fallback() {
    if (still) still.hidden = originalFallbackHidden;
    release(); controls();
    stage.dataset.render = 'fallback';
    stage.dataset.motion = 'static';
    stage.removeAttribute('tabindex');
    stage.style.cursor = ''; stage.style.touchAction='';
  }
  controls();
  try {
    if (navigator.connection?.saveData) { fallback(); return; }
    const attrs = { alpha:true, antialias:true, premultipliedAlpha:true, powerPreference:'low-power', stencil:false };
    const gl = context = canvas.getContext('webgl2', attrs);
    if (!gl) { fallback(); return; }
    // Reuse the audited Three.js copy shipped with this portfolio. No duplicate package.
    const [library, packet] = await Promise.all([
      import('./vendor/three-0.187.0.min.js'),
      fetch(new URL('./assets/molar-surface.bin?v=original', import.meta.url), { signal })
        .then(r => { if (!r.ok) throw Error('Missing tooth surface'); return r.arrayBuffer(); })
    ]);
    T = library;
    renderer = new T.WebGLRenderer({ canvas, context:gl, ...attrs });
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = T.SRGBColorSpace;
    renderer.toneMapping = T.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.03;
    scene = new T.Scene();
    camera = new T.OrthographicCamera(-2,2,2,-2,.1,30);
    camera.position.set(1.3,2.65,8); camera.lookAt(0,-.055,0);
    environment = softbox(T, renderer); scene.environment = environment.texture;
    scene.environmentIntensity = .74;
    scene.add(new T.AmbientLight(0xbcced4,.23));
    for (const [color,power,x,y,z] of [
      [0xffedce,1.76,-3.3,4.8,3.6], [0xb8deef,.72,4.5,1.4,2.6],
      [0xd5f5ff,2.05,1.5,3.8,-3.1], [0xffe6c1,.22,-1,-3,2]
    ]) {
      const light = new T.DirectionalLight(color,power); light.position.set(x,y,z); scene.add(light);
    }
    assembly = new T.Group(); scene.add(assembly);
    surface = unpack(packet, T); drawables.add(surface);
    material = enamelMaterial(T, uniforms);
    assembly.add(new T.Mesh(surface,material));
    scannerMaterial = new T.MeshBasicMaterial({ color:0x9befff, toneMapped:false, transparent:true, depthWrite:false, opacity:0 });
    const ring = new T.TorusGeometry(1.13,.006,8,144); drawables.add(ring);
    scanner = new T.Mesh(ring,scannerMaterial); scanner.rotation.x = Math.PI*.5; scanner.scale.y = .81; assembly.add(scanner);
    shadowTexture = contactTexture(T);
    shadowMaterial = new T.MeshBasicMaterial({ map:shadowTexture, color:0x263645, transparent:true, opacity:.24, depthWrite:false, toneMapped:false });
    const plane = new T.PlaneGeometry(3.12,2.25); drawables.add(plane);
    shadow = new T.Mesh(plane,shadowMaterial); shadow.rotation.x = -Math.PI*.5; shadow.position.y = -1.59; shadow.renderOrder = -1; scene.add(shadow);
    stage.append(canvas); updateSize();
    live = true;
    const rect = stage.getBoundingClientRect(); inView = rect.bottom > 0 && rect.top < innerHeight;
    readScroll(); update(0,true);
    renderer.render(scene,camera);
    if (gl.isContextLost() || renderer.info.render.triangles < surface.index.count / 3) throw Error('Surface was not drawn');
    if (still) still.hidden = true;
    stage.dataset.render = 'webgl'; stage.dataset.triangles = String(surface.index.count / 3);
    stage.setAttribute('tabindex','0');
    stage.setAttribute('role','group');
    if (!stage.hasAttribute('aria-label')) stage.setAttribute('aria-label','Объёмная модель моляра. Вращение 360 градусов по двум осям. Перетащите в любом направлении или используйте четыре клавиши со стрелками. Home сбрасывает ручной поворот.');
    stage.style.touchAction = 'none'; stage.style.cursor = 'grab';
    controls();
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); fallback(); },{ once:true,signal });
    document.addEventListener('visibilitychange', refresh, {signal});
    window.addEventListener('pageshow', refresh, {signal});
    window.addEventListener('pagehide', e => { if (e.persisted) stop(); else release(); }, {signal});
    window.addEventListener('scroll', readScroll, {passive:true,signal});
    if ('ResizeObserver' in window) {
      resize = new ResizeObserver(() => { if (live) { updateSize(); if (inView) paintStatic(); } }); resize.observe(stage);
    } else window.addEventListener('resize', () => { updateSize(); refresh(); }, {signal});
    if ('IntersectionObserver' in window) {
      intersection = new IntersectionObserver(entries => { inView = entries[0].isIntersecting; refresh(); });
      intersection.observe(stage);
    }
    motion.addEventListener('change', () => { motionOverride=false; controls(); refresh(); }, {signal});
    for (const button of choices) button.addEventListener('click', () => {
      const next = button.dataset.toothMode;
      if (!['enamel','scan'].includes(next)) return;
      mode = next; controls(); refresh();
    }, {signal});
    pause?.addEventListener('click', () => { if(suppressMotion()){motionOverride=true;paused=false;}else paused=!paused; controls(); refresh(); }, {signal});
    stage.addEventListener('keydown', e => {
      if (!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home'].includes(e.key)) return;
      e.preventDefault();
      if(e.key==='Home') { orbit=0; pitchOrbit=0; }
      else if(e.key==='ArrowLeft'||e.key==='ArrowRight') orbit += e.key==='ArrowRight'?Math.PI/12:-Math.PI/12;
      else pitchOrbit += e.key==='ArrowDown'?Math.PI/12:-Math.PI/12;
      refresh();
    }, {signal});
    stage.addEventListener('pointerdown', e => {
      if (e.button !== 0 || !e.isPrimary) return;
      drag = { id:e.pointerId,x:e.clientX,y:e.clientY,origin:orbit,pitchOrigin:pitchOrbit,active:true };
      stage.setPointerCapture(e.pointerId); stage.style.cursor='grabbing';
    }, {signal});
    stage.addEventListener('pointermove', e => {
      const r = stage.getBoundingClientRect();
      if (drag && drag.id === e.pointerId) {
        const dx = e.clientX-drag.x, dy = e.clientY-drag.y;
        // Both horizontal and vertical motion are unrestricted, even beyond one revolution.
        orbit = drag.origin + dx / Math.max(100,r.width*.78)*Math.PI*2;
        pitchOrbit = drag.pitchOrigin + dy / Math.max(100,r.height*.78)*Math.PI*2;
        refresh();
      }
    }, {passive:true,signal});
    const endDrag = () => { drag = null; stage.style.cursor = 'grab'; };
    stage.addEventListener('pointerup',endDrag,{signal});
    stage.addEventListener('pointercancel',endDrag,{signal});
    stage.addEventListener('lostpointercapture',endDrag,{signal});
    stage.addEventListener('pointerleave', () => { if (drag && !stage.hasPointerCapture(drag.id)) endDrag(); }, {signal});
    refresh();
  } catch (error) {
    // JS-disabled / unsupported GPUs and failed local asset loads retain the authored still.
    fallback();
  }
  function updateSize() {
    const { width,height } = stage.getBoundingClientRect();
    const w=Math.max(1,width), h=Math.max(1,height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, w < 520 ? 1.6 : 1.85));
    renderer.setSize(Math.round(w),Math.round(h),false);
    const aspect=w/h, half=Math.max(1.70,1.28/aspect);
    camera.left=-half*aspect; camera.right=half*aspect; camera.top=half; camera.bottom=-half; camera.updateProjectionMatrix();
  }
  function readScroll() {
    const r = stage.getBoundingClientRect();
    travel = Math.min(1,Math.max(0,-r.top / Math.max(300,r.height)));
  }
  function update(dt, immediate=false) {
    const damp = immediate ? 1 : 1-Math.exp(-7*dt);
    const free = !paused && !suppressMotion();
    scanMix += ((mode==='scan'?1:0)-scanMix)*damp;
    easedOrbit += (orbit-easedOrbit)*damp;
    easedPitch += (pitchOrbit-easedPitch)*damp;
    easedTravel += ((free?travel:0)-easedTravel)*damp;
    const t = elapsed;
    // YXZ keeps yaw around the vertical axis and leaves pitch completely free.
    // Both angles remain unbounded (one complete manual turn is not clamped).
    const yawAngle=-.12+(t*Math.PI*2/18)+easedOrbit;
    const pitchAngle=.23+easedPitch;
    assembly.rotation.set(pitchAngle,yawAngle,-.12,'YXZ');
    assembly.position.set(0,.085 + .043*Math.sin(t*.84) + easedTravel*.055,0);
    const yaw=assembly.rotation.y.toFixed(3), pitch=assembly.rotation.x.toFixed(3), scroll=easedTravel.toFixed(3);
    if(stage.dataset.yaw!==yaw) stage.dataset.yaw=yaw;
    if(stage.dataset.pitch!==pitch) stage.dataset.pitch=pitch;
    // Quaternion mirrors the actual drawn orientation, independent of Euler wrap.
    stage.dataset.orientation=assembly.quaternion.toArray().map(n=>n.toFixed(5)).join(',');
    if(stage.dataset.scroll!==scroll) stage.dataset.scroll=scroll;
    const measure = -.07 + .88*Math.sin(t*.79+.21);
    uniforms.uScan.value = scanMix; uniforms.uSection.value = measure;
    scanner.position.y = measure; scanner.visible = scanMix>.007; scannerMaterial.opacity = scanMix*.74;
    shadowMaterial.opacity = .24 - .035*Math.sin(t*.84);
  }
  function paintStatic() {
    if (!live || !inView || document.hidden) return;
    update(0,true); renderer.render(scene,camera);
  }
  function refresh() {
    if (!live) return;
    if (!inView || document.hidden) { stop(); stage.dataset.motion='offscreen'; return; }
    if (suppressMotion() || paused || fixedTime !== null) {
      stop(); stage.dataset.motion=paused?'paused':'static'; paintStatic(); return;
    }
    stage.dataset.motion='running';
    if (looping) return;
    looping = true; renderer.setAnimationLoop(stamp => {
      if (stamp-lastPaint < 1000/35 && last!==null) return;
      const dt = last===null ? 0 : Math.min(.09,Math.max(0,(stamp-last)/1000));
      last=stamp; lastPaint=stamp; if (!drag?.active) elapsed+=dt; update(dt); renderer.render(scene,camera);
    });
  }
}

function unpack(buffer,T) {
  const header = new DataView(buffer);
  if (buffer.byteLength<16 || header.getUint32(0,false)!==0x46544d32) throw Error('Invalid tooth format');
  const n=header.getUint32(4,true), faces=header.getUint32(8,true), scale=header.getFloat32(12,true);
  if (n<100 || n>=65536 || buffer.byteLength!==16+n*9+(n%2)+faces*6 || !Number.isFinite(scale)) throw Error('Invalid tooth surface');
  const quant=new Int16Array(buffer,16,n*3), oct=new Int8Array(buffer,16+n*6,n*2);
  const position=new Float32Array(n*3), normal=new Float32Array(n*3);
  for (let i=0;i<n;++i) {
    for(let k=0;k<3;++k) position[i*3+k]=quant[i*3+k]*scale;
    let x=oct[i*2]/127,y=oct[i*2+1]/127; const z=1-Math.abs(x)-Math.abs(y);
    if (z<0) { const prev=x; x=(1-Math.abs(y))*(x<0?-1:1); y=(1-Math.abs(prev))*(y<0?-1:1); }
    const inv=1/Math.hypot(x,y,z); normal[i*3]=x*inv; normal[i*3+1]=y*inv; normal[i*3+2]=z*inv;
  }
  const packedAO=new Uint8Array(buffer,16+n*8,n);
  const ao=Float32Array.from(packedAO,v=>v/255);
  const geo=new T.BufferGeometry();
  geo.setAttribute('formaIrradiance',new T.Float32BufferAttribute(ao,1));
  geo.setAttribute('position',new T.Float32BufferAttribute(position,3));
  geo.setAttribute('normal',new T.Float32BufferAttribute(normal,3));
  geo.setIndex(Array.from(new Uint16Array(buffer,16+n*9+(n%2),faces*3)));
  geo.computeBoundingSphere(); return geo;
}

function enamelMaterial(T,uniforms) {
  const mat = new T.MeshPhysicalMaterial({
    color:0xffffff, metalness:0., roughness:.25, clearcoat:.54, clearcoatRoughness:.16,
    ior:1.54, specularIntensity:.91, envMapIntensity:1.03
  });
  mat.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 vFormaP; attribute float formaIrradiance; varying float vFormaLight;')
      .replace('#include <begin_vertex>','#include <begin_vertex>\n vFormaP=position; vFormaLight=formaIrradiance;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>',`#include <common>
      varying vec3 vFormaP; varying float vFormaLight; uniform float uScan; uniform float uSection;`)
      .replace('#include <color_fragment>',`#include <color_fragment>
        float level=vFormaP.y;
        float cervix=.11+.06*sin(vFormaP.x*3.1+vFormaP.z*1.7)+.035*cos(vFormaP.z*4.2);
        float enamel=smoothstep(cervix-.53,cervix+.46,level);
        float tip=smoothstep(-1.32,-.35,level);
        vec3 rootColor=mix(vec3(.53,.40,.27),vec3(.79,.66,.48),tip);
        vec3 crownColor=mix(vec3(.86,.78,.62),vec3(.99,.96,.85),smoothstep(.10,.99,level));
        vec3 porcelain=mix(rootColor,crownColor,enamel);
        float fiber=sin(vFormaP.x*64.+vFormaP.z*45.+3.*sin(level*3.2))*sin(level*19.-vFormaP.z*6.);
        vec2 oc=vec2(vFormaP.x+.045*vFormaP.z-.05*(level-.10),-vFormaP.z+.035*vFormaP.x);
        float fissA=(oc.y-.045*sin(oc.x*9.)+.045*oc.x)/.050;
        float fissB=(oc.x+.07*sin(oc.y*7.))/.060;
        float sulcus=(exp(-fissA*fissA)*exp(-pow(abs(oc.x/.62),6.))+.68*exp(-fissB*fissB)*exp(-pow(abs(oc.y/.48),6.)))*smoothstep(.88,1.04,level);
        porcelain*=1.-min(1.,sulcus)*vec3(.063,.093,.132);
        porcelain*=1.+fiber*.013*(1.-enamel);
        float perikymata=sin(level*112.0+5.0*sin(vFormaP.x*8.0)+3.6*sin(vFormaP.z*7.0));
        float mottle=sin(vFormaP.x*31.+vFormaP.z*23.)*sin(vFormaP.y*26.-vFormaP.z*17.);
        porcelain*=1.0+(.0028*perikymata+.009*mottle)*enamel;
        vec3 scanTint=mix(vec3(.07,.22,.32),vec3(.26,.64,.70),enamel);
        float lat=abs(fract(level*5.5+.5)-.5);
        float bands=(1.-smoothstep(.011,.026+fwidth(level)*2.,lat))*.22;
        float lon=abs(fract(atan(vFormaP.z,vFormaP.x)*7.0+.5)-.5);
        float meridian=(1.-smoothstep(.009,.025+fwidth(lon),lon))*.075;
        bands+=meridian;
        float slice=1.-smoothstep(.002,.021+fwidth(level),abs(level-uSection));
        vec3 inspected=mix(scanTint,vec3(.68,.95,1.),clamp(slice*.89+bands,0.,1.));
        diffuseColor.rgb*=mix(porcelain,inspected,uScan)*mix(vec3(.57,.53,.48),vec3(1.),vFormaLight);`)
      .replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
        roughnessFactor=mix(.54,.235,smoothstep(-.30,.58,vFormaP.y)) + .007*sin(vFormaP.y*91.+vFormaP.x*19.+vFormaP.z*8.) + .07*uScan;`)
      .replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
        float microEnamel=smoothstep(-.15,.62,vFormaP.y);
        float fineGrain=sin(vFormaP.x*77.+vFormaP.z*52.+4.*sin(vFormaP.y*37.))*sin(vFormaP.y*80.+vFormaP.z*19.);
        float subtleRidge=sin(vFormaP.y*112.+5.*sin(vFormaP.x*8.)+3.6*sin(vFormaP.z*7.));
        float detailHeight=mix(.00042*fineGrain,.00011*subtleRidge+.00012*fineGrain,microEnamel);
        vec3 sx=dFdx(-vViewPosition);vec3 sy=dFdy(-vViewPosition);
        vec3 rx=cross(sy,normal);vec3 ry=cross(normal,sx);
        float determinant=dot(sx,rx)*faceDirection;
        vec3 surfaceGradient=sign(determinant)*(dFdx(detailHeight)*rx+dFdy(detailHeight)*ry);
        normal=normalize(max(abs(determinant),1e-8)*normal-surfaceGradient*(1.-uScan*.60));`)
      .replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
        totalEmissiveRadiance+=vec3(.08,.72,.83)*uScan*(1.-smoothstep(.002,.019,abs(vFormaP.y-uSection)));`);
  };
  return mat;
}

function softbox(T,renderer) {
  const c=document.createElement('canvas'); c.width=512; c.height=256;
  const ctx=c.getContext('2d'); const sky=ctx.createLinearGradient(0,0,0,c.height);
  for (const [s,col] of [[0,'#c4cbd0'],[.30,'#a8b6c3'],[.52,'#46546a'],[.68,'#83868a'],[1,'#676257']]) sky.addColorStop(s,col);
  ctx.fillStyle=sky; ctx.fillRect(0,0,512,256);
  const box=(x,y,w,h,blur,col) => {ctx.save();ctx.filter='blur('+blur+'px)';ctx.fillStyle=col;ctx.fillRect(x,y,w,h);ctx.restore();};
  box(30,40,108,66,8,'#fff8e9'); box(188,37,14,109,3,'#ecf6ff'); box(328,12,68,61,6,'#ffffff');
  box(412,93,26,80,5,'#cbe8ff'); box(246,108,59,68,7,'#25272c');
  const tex=new T.CanvasTexture(c); tex.mapping=T.EquirectangularReflectionMapping; tex.colorSpace=T.SRGBColorSpace;
  const pmrem=new T.PMREMGenerator(renderer);
  try { return pmrem.fromEquirectangular(tex); } finally { tex.dispose(); pmrem.dispose(); }
}
function contactTexture(T) {
  const c=document.createElement('canvas'); c.width=c.height=64;
  const ctx=c.getContext('2d'); const gradient=ctx.createRadialGradient(32,32,1,32,32,31);
  for (const [p,a] of [[0,.82],[.19,.67],[.42,.38],[.70,.10],[1,0]]) gradient.addColorStop(p,'rgba(255,255,255,'+a+')');
  ctx.fillStyle=gradient;ctx.fillRect(0,0,64,64); return new T.CanvasTexture(c);
}
