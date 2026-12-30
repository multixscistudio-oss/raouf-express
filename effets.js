// Effets graphiques (shaders) de la demo.
// Sous Windows, chaque effet est traduit puis compile par DirectX : c'est long, et le moteur les demande tous d'un coup,
// meme ceux qui ne dessinent jamais rien. Ici, ceux qui servent sont prepares pendant le telechargement, en parallele,
// et les autres ne sont fabriques que s'ils doivent vraiment dessiner.
'use strict';
class Source { constructor(type) { this.type = type; this.texte = ''; } }
class Effet { constructor() { this.sources = []; this.attributs = []; this.retour = null; this.vrai = null; this.fiche = null; this.valeurs = new Map(); this.blocs = new Map(); } }
class Reglage { constructor(effet, nom) { this.effet = effet; this.nom = nom; this.vrai = undefined; } }

// empreinte d'un texte (53 bits)
function empreinte(t) {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < t.length; i++) { const c = t.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ a >>> 16, 2246822507) ^ Math.imul(b ^ b >>> 13, 3266489909); b = Math.imul(b ^ b >>> 16, 2246822507) ^ Math.imul(a ^ a >>> 13, 3266489909);
  return 4294967296 * (2097151 & b) + (a >>> 0);
}

// releve compact -> fiches : textes des effets utiles, noms des reglages de tous les effets connus
function litFiches(d) {
  const F = new Map(), texte = s => { const l = []; for (let i = 0; i < s.length; i += 2) for (let k = 0; k < s[i + 1]; k++) l.push(d.lignes[s[i] + k]); return l.join('\n'); };
  for (const q of d.effets) {
    const u = q.u.map(i => d.reglages[i]);
    F.set(q.h, { h: q.h, v: q.v && texte(q.v), f: q.f && texte(q.f), rang: q.n || 0, lots: q.l || [0, 0, 0], retour: q.t || null, u, noms: new Set(u.filter(x => x[3]).map(x => x[0].replace(/\[0\]$/, ''))), b: q.b.map(i => d.blocs[i]), pret: null, encours: null });
  }
  return F;
}

// Sans carte graphique (tout = vrai), tout ce qui est ecrit est calcule pour chaque sommet et chaque point, meme les conditions jamais remplies :
// on retire des textes ce qui ne change pas l'image (reglages d'ecran neutres, conversions qui s'annulent, valeurs jamais lues).
function allege(vs, fs, tout) {
  if (fs.includes('we always tonemap')) return [vs, fs];   // image finale du moteur : inchangee
  if (!tout && !(fs.includes('#define MODE_UNSHADED\n') && fs.includes('#define FOG_DISABLED\n'))) return [vs, fs];   // avec une carte graphique : seulement les matieres legeres du jeu
  fs = fs.replace('#define APPLY_TONEMAPPING\n', '');
  if (!fs.includes('#define MODE_UNSHADED\n')) return [vs, fs];
  if (!fs.includes('#define FOG_DISABLED\n')) { const f = t => t.replace('#define MODE_UNSHADED\n', '#define MODE_UNSHADED\n#define FOG_DISABLED\n'); vs = f(vs); fs = f(fs); }   // la brume est deja dans les couleurs
  const normales = /\tif \(bool\(model_flags & uint\(FLAGS_NON_UNIFORM_SCALE\)\)\) \{\n\t\tmodel_normal_matrix = transpose\(inverse\(mat3\(model_matrix\)\)\);\n\t\} else \{\n\t\tmodel_normal_matrix = mat3\(model_matrix\);\n\t\}\n/;
  vs = vs.replace(normales, '\tmodel_normal_matrix = mat3(model_matrix);\n').replace('invariant gl_Position;', '').replace('gl_PointSize = point_size;', '');
  fs = fs.replace(normales, '\tmodel_normal_matrix = mat3(model_matrix);\n').replace(/\n\s*albedo = srgb_to_linear\(albedo\);/, '\n').replace('frag_color.rgb = linear_to_srgb(frag_color.rgb);', '');
  if (!vs.includes('m_compresse')) vs = vs.replace(/\tvec3 binormal;\n\tfloat binormal_sign;[\s\S]*?binormal \*= binormal_sign;\n\t\}\n/, '');   // tangentes : seuls les maillages compresses en tirent leur normale
  const i = fs.indexOf('model_normal_matrix = mat3(model_matrix);\n'), k = fs.indexOf('albedo = max(albedo, vec3(0.0));'), code = fs.slice(i + 42, k), lu = n => i < 0 || k < i || new RegExp('(^|[^\\w.])' + n + '\\b').test(code);
  if (!lu('normal')) { fs = fs.replace('vec3 normal = normal_interp;', 'vec3 normal = vec3(0.0, 0.0, 1.0);'); vs = vs.replace('normal_interp = normalize(normal);', 'normal_interp = vec3(0.0);'); }
  if (!lu('vertex') && !lu('view')) fs = fs.replace('vec3 vertex = vertex_interp;', 'vec3 vertex = vec3(0.0);').replace('vec3 view = -normalize(vertex_interp);', 'vec3 view = vec3(0.0);');
  if (!lu('uv')) fs = fs.replace('vec2 uv = uv_interp;', 'vec2 uv = vec2(0.0);');
  if (!lu('uv2')) fs = fs.replace('vec2 uv2 = uv2_interp;', 'vec2 uv2 = vec2(0.0);');
  if (!lu('color')) fs = fs.replace('vec4 color = color_interp;', 'vec4 color = vec4(1.0);');
  return [vs, fs];
}

function installeEffets(gl, fiches, logiciel) {
  const P = WebGL2RenderingContext.prototype, PAR = P.getExtension.call(gl, 'KHR_parallel_shader_compile'), RIEN = 0xFFFFFFFF;
  let courant = null;
  const stat = { prevus: 0, prets: 0, refuses: 0, inconnus: 0, tardifs: 0, evites: 0 };

  function cree(vs, fs, attributs, retour) {
    if (!window.raoufBrut) [vs, fs] = allege(vs, fs, logiciel);
    const p = P.createProgram.call(gl);
    for (const [type, texte] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = P.createShader.call(gl, type); P.shaderSource.call(gl, s, texte); P.compileShader.call(gl, s); P.attachShader.call(gl, p, s); P.deleteShader.call(gl, s);
    }
    for (const [i, nom] of attributs) P.bindAttribLocation.call(gl, p, i, nom);
    if (retour) P.transformFeedbackVaryings.call(gl, p, retour[0], retour[1]);
    P.linkProgram.call(gl, p); return p;
  }
  // donne a un effet son vrai programme, puis lui remet les reglages recus entre-temps
  function fabrique(e) {
    const f = e.fiche, de = t => (e.sources.find(s => s.type === t) || { texte: '' }).texte;
    if (f && (f.pret || f.encours)) { e.vrai = f.pret || f.encours; f.pret = f.encours = null; } else e.vrai = cree(de(gl.VERTEX_SHADER), de(gl.FRAGMENT_SHADER), e.attributs, e.retour);
    if (e.valeurs.size || e.blocs.size) {
      P.useProgram.call(gl, e.vrai);
      for (const [cle, [fn, a]] of e.valeurs) { const l = P.getUniformLocation.call(gl, e.vrai, cle); if (l) P[fn].apply(gl, [l, ...a]); }
      for (const [nom, k] of e.blocs) { const i = P.getUniformBlockIndex.call(gl, e.vrai, nom); if (i !== RIEN) P.uniformBlockBinding.call(gl, e.vrai, i, k); }
      e.valeurs.clear(); e.blocs.clear();
    }
    P.useProgram.call(gl, courant ? courant.vrai : null);
  }
  const vrai = e => { if (!(e instanceof Effet)) return e; if (!e.vrai) fabrique(e); return e.vrai; };

  gl.createShader = type => new Source(type);
  gl.shaderSource = (s, texte) => { s.texte = texte; };
  gl.compileShader = () => {};
  gl.getShaderParameter = (s, q) => q === gl.SHADER_TYPE ? s.type : q !== gl.DELETE_STATUS;
  gl.getShaderInfoLog = () => '';
  gl.getShaderSource = s => s.texte;
  gl.deleteShader = () => {};
  gl.isShader = s => s instanceof Source;
  gl.createProgram = () => new Effet();
  gl.attachShader = (e, s) => { e.sources.push(s); };
  gl.detachShader = (e, s) => { e.sources = e.sources.filter(x => x !== s); };
  gl.bindAttribLocation = (e, i, nom) => { e.attributs.push([i, nom]); };
  gl.transformFeedbackVaryings = (e, noms, mode) => { e.retour = [Array.from(noms), mode]; };
  gl.linkProgram = e => {
    const t = e.sources.map(s => s.type === gl.VERTEX_SHADER ? s.texte : '').join('') + '\0' + e.sources.map(s => s.type === gl.FRAGMENT_SHADER ? s.texte : '').join('');
    if (e.vrai) { P.deleteProgram.call(gl, e.vrai); e.vrai = null; }
    e.valeurs.clear(); e.blocs.clear(); e.fiche = fiches.get(empreinte(t)) || null;
    if (!e.fiche) { stat.inconnus++; fabrique(e); } else if (e.fiche.pret) fabrique(e); else stat.evites++;
  };
  gl.isProgram = e => e instanceof Effet || P.isProgram.call(gl, e);
  gl.deleteProgram = e => { if (e instanceof Effet) { if (e.vrai) P.deleteProgram.call(gl, e.vrai); if (courant === e) courant = null; } };
  gl.useProgram = e => { courant = e || null; if (!e || e.vrai) P.useProgram.call(gl, e ? e.vrai : null); };
  gl.getProgramInfoLog = e => e.vrai ? P.getProgramInfoLog.call(gl, e.vrai) : '';
  gl.getProgramParameter = (e, q) => {
    if (!e.vrai) switch (q) {
      case gl.LINK_STATUS: case gl.VALIDATE_STATUS: return true;
      case gl.DELETE_STATUS: return false;
      case gl.ACTIVE_UNIFORMS: return e.fiche.u.length;
      case gl.ACTIVE_UNIFORM_BLOCKS: return e.fiche.b.length;
    }
    return P.getProgramParameter.call(gl, vrai(e), q);
  };
  gl.getActiveUniform = (e, i) => { if (e.vrai) return P.getActiveUniform.call(gl, e.vrai, i); const u = e.fiche.u[i]; return u ? { name: u[0], size: u[1], type: u[2] } : null; };
  gl.getUniformLocation = (e, nom) => e.vrai ? P.getUniformLocation.call(gl, e.vrai, nom) : e.fiche.noms.has(nom.replace(/\[\d+\]$/, '')) ? new Reglage(e, nom) : null;
  gl.getUniformBlockIndex = (e, nom) => { if (e.vrai) return P.getUniformBlockIndex.call(gl, e.vrai, nom); const i = e.fiche.b.indexOf(nom); return i < 0 ? RIEN : i; };
  gl.uniformBlockBinding = (e, i, k) => { if (e.vrai) P.uniformBlockBinding.call(gl, e.vrai, i, k); else e.blocs.set(e.fiche.b[i], k); };
  for (const n of ['getActiveAttrib', 'getActiveUniformBlockName', 'getActiveUniformBlockParameter', 'getActiveUniforms', 'getAttribLocation', 'getFragDataLocation', 'getTransformFeedbackVarying', 'getUniform', 'getUniformIndices', 'validateProgram'])
    gl[n] = (e, a, b) => P[n].call(gl, vrai(e), a, b);
  for (const n of Object.getOwnPropertyNames(P).filter(n => /^uniform(Matrix)?\d/.test(n))) {
    const f = P[n];
    gl[n] = (l, a, b, c, d) => {
      if (!(l instanceof Reglage)) { f.call(gl, l, a, b, c, d); return; }
      const e = l.effet;
      if (e.vrai) { if (l.vrai === undefined) l.vrai = P.getUniformLocation.call(gl, e.vrai, l.nom); f.call(gl, l.vrai, a, b, c, d); return; }
      const M = n.startsWith('uniformMatrix'), t = M ? b : a;   // tableau dans la memoire du moteur : a recopier
      if (typeof t === 'object') { const k = (M ? c : b) || 0, z = (M ? d : c) || t.length - k, copie = t.slice(k, k + z); e.valeurs.set(l.nom, [n, M ? [a, copie] : [copie]]); }
      else e.valeurs.set(l.nom, [n, [a, b, c, d].filter(x => x !== undefined)]);
    };
  }
  for (const n of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements', 'beginTransformFeedback']) {
    const f = P[n];
    gl[n] = (a, b, c, d, e, g) => { if (courant !== null && courant.vrai === null) { stat.tardifs++; fabrique(courant); } f.call(gl, a, b, c, d, e, g); };
  }
  gl.getParameter = q => q === gl.CURRENT_PROGRAM ? courant : P.getParameter.call(gl, q);

  // Sous Windows, chaque effet est compile par un ouvrier a part (pixels, sommets) : plusieurs a la fois, sans attendre.
  const pause = ms => new Promise(r => setTimeout(r, ms)), coeurs = navigator.hardwareConcurrency || 4;
  let joue = false;   // vrai quand la partie est affichee : le reste se fait doucement
  const large = () => !PAR ? 1 : joue ? 2 : Math.max(3, Math.min(/Android/i.test(navigator.userAgent) ? 4 : 12, coeurs - 1));
  // fabrique les effets d'un lot, plusieurs a la fois, sans jamais bloquer la page
  async function lance(L, avance) {
    const file = new Map(); let i = 0, faits = 0, vu = performance.now();
    while ((i < L.length || file.size) && !gl.isContextLost()) {
      while (file.size < large() && i < L.length) { const f = L[i++]; if (!f.v) { faits++; continue; } f.encours = cree(f.v, f.f, [], f.retour); f.v = f.f = null; file.set(f, f.encours); }
      P.flush.call(gl); await pause(PAR ? 12 : 0);
      for (const [f, p] of file) {
        if (f.encours !== p) { file.delete(f); faits++; continue; }   // deja pris par le jeu
        if (PAR && !P.getProgramParameter.call(gl, p, PAR.COMPLETION_STATUS_KHR)) continue;
        file.delete(f); f.encours = null; faits++;
        if (P.getProgramParameter.call(gl, p, gl.LINK_STATUS)) { f.pret = p; stat.prets++; } else { stat.refuses++; console.warn('effet refuse : ' + P.getProgramInfoLog.call(gl, p)); P.deleteProgram.call(gl, p); }
        vu = performance.now(); avance(faits, L.length);
        if (!PAR) break;
      }
      if (performance.now() - vu > 60000) { stat.lents = file.size; return; }   // carte bloquee : le jeu fera le reste lui-meme
    }
  }
  // niveau de graphismes 0, 1 ou 2 ; chacun a ses effets
  const lot = (k, niveau) => [...fiches.values()].filter(f => f.v && f.lots[niveau] === k).sort((a, b) => a.rang - b.rang);
  async function prepare(avance, niveau) {
    joue = false; const L = lot(1, niveau); stat.prevus = L.length; stat.t0 = performance.now(); avance(0, L.length); await lance(L, avance); stat.t1 = performance.now();
    lance(lot(2, niveau), () => {}).then(() => { stat.t2 = performance.now(); });   // ceux des autres quartiers, de la nuit et de la pluie
  }
  return { prepare, stat, commence() { joue = true; } };
}
