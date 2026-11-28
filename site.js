const heroVisual = document.querySelector('#hero-visual');
const heroMotionToggle = document.querySelector('.hero-motion-toggle');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

// The poster supplies the glass texture. Warp the arch, crossing and feet
// independently, then relight only the tinted parts of the sampled material.
function createRibbonRenderer(canvas, poster) {
  const gl = canvas.getContext('webgl', { alpha: false, antialias: false, depth: false, powerPreference: 'low-power' });
  if (!gl) return null;
  const program = gl.createProgram();
  const shaders = [
    [gl.VERTEX_SHADER, `
      attribute vec2 corner;
      varying vec2 uv;
      void main() {
        uv = vec2(.5 + corner.x * .5, .5 - corner.y * .5);
        gl_Position = vec4(corner, 0., 1.);
      }`],
    [gl.FRAGMENT_SHADER, `
      #ifdef GL_FRAGMENT_PRECISION_HIGH
        precision highp float;
      #else
        precision mediump float;
      #endif
      uniform sampler2D poster;
      uniform float phase;
      uniform vec2 pointer;
      varying vec2 uv;
      float zone(vec2 center, vec2 radius) {
        vec2 p = (uv - center) / radius;
        return exp(-dot(p, p));
      }
      void main() {
        float crown = zone(vec2(.64,.22), vec2(.23,.29));
        float fold = zone(vec2(.57,.59), vec2(.33,.21));
        float left = zone(vec2(.35,.79), vec2(.18,.19));
        float right = zone(vec2(.83,.73), vec2(.18,.24));
        vec2 shift = crown * vec2(.045*sin(phase), .023*sin(phase*2.))
                   + fold * vec2(-.021*sin(phase), .041*sin(phase-.65))
                   + left * vec2(.018*sin(phase+.8), -.009*sin(phase))
                   + right * vec2(-.030*sin(phase-.8), .018*sin(phase));
        shift += pointer * (crown*.014 - fold*.007 + right*.006);
        vec2 sampleAt = uv - shift;
        vec3 glass = texture2D(poster, sampleAt).rgb;
        float tint = smoothstep(.04, .23, glass.g-glass.r);
        vec2 axis = (sampleAt - vec2(.61,.55))*vec2(1.,.82);
        float sweep = .5 + .5*cos(atan(axis.y,axis.x) - phase + sampleAt.y*2.);
        float glint = pow(sweep, 13.);
        glass += tint * (vec3(.13,.12,.085)*glint - vec3(.022,.03,.017)*(1.-sweep));
        gl_FragColor = vec4(glass,1.);
      }`]
  ];
  for (const [type, source] of shaders) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 1,-1, -1,1, 1,1]), gl.STATIC_DRAW);
  const corner = gl.getAttribLocation(program, 'corner');
  gl.enableVertexAttribArray(corner);
  gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, poster);
  const phase = gl.getUniformLocation(program, 'phase');
  const pointer = gl.getUniformLocation(program, 'pointer');
  return (time, x, y) => {
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform1f(phase, time % 8400 / 8400 * Math.PI * 2);
    gl.uniform2f(pointer, x, y);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };
}

if (heroVisual && heroMotionToggle) {
  const canvas = heroVisual.querySelector('canvas');
  const poster = heroVisual.querySelector('img');
  let render, frame = 0, last = 0, elapsed = 0, visible = true, attempted = false;
  let targetX = 0, targetY = 0, x = 0, y = 0;
  function resize() {
    const width = Math.max(1, Math.min(1440, Math.round(heroVisual.clientWidth * Math.min(devicePixelRatio, 1.6))));
    if (canvas.width !== width) {
      canvas.width = width;
      canvas.height = Math.round(width * poster.naturalHeight / poster.naturalWidth) || 1;
      if (render) render(elapsed, x, y);
    }
  }
  function draw(now) {
    if (!last || now - last >= 30) {
      const dt = last ? Math.min(now - last, 80) : 0;
      elapsed += dt;
      last = now;
      const follow = 1 - Math.exp(-dt / 180);
      x += (targetX - x) * follow;
      y += (targetY - y) * follow;
      render(elapsed, x, y);
      canvas.hidden = false;
    }
    frame = requestAnimationFrame(draw);
  }
  function sync() {
    const playing = visible && !document.hidden && !heroVisual.hasAttribute('data-paused') && !reducedMotion.matches;
    if (playing && canvas && !attempted && poster.complete && poster.naturalWidth) {
      attempted = true;
      try { render = createRibbonRenderer(canvas, poster); } catch { /* Keep the CSS rendition when the texture is unavailable. */ }
      if (render) {
        heroVisual.setAttribute('data-surface', '');
        resize();
      }
    }
    if (playing && render && !frame) frame = requestAnimationFrame(draw);
    if (!playing && frame) {
      cancelAnimationFrame(frame);
      frame = last = 0;
    }
    if (canvas && reducedMotion.matches) canvas.hidden = true;
  }
  const stage = heroVisual.closest('.hero-inner');
  stage.addEventListener('pointermove', event => {
    if (event.pointerType !== 'mouse' || !frame) return;
    const rect = heroVisual.getBoundingClientRect();
    targetX = Math.max(-1, Math.min(1, 2 * (event.clientX - rect.left) / rect.width - 1));
    targetY = Math.max(-1, Math.min(1, 2 * (event.clientY - rect.top) / rect.height - 1));
  });
  stage.addEventListener('pointerleave', () => { targetX = targetY = 0; });
  canvas?.addEventListener('webglcontextlost', () => {
    cancelAnimationFrame(frame);
    frame = 0;
    render = null;
    canvas.hidden = true;
    heroVisual.removeAttribute('data-surface');
  });
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      heroVisual.toggleAttribute('data-offscreen', !visible);
      sync();
    }).observe(heroVisual);
  }
  window.addEventListener('resize', () => { if (render) resize(); });
  reducedMotion.addEventListener('change', sync);
  document.addEventListener('visibilitychange', sync);
  poster.addEventListener('load', sync, { once: true });
  heroMotionToggle.addEventListener('click', () => {
    const paused = heroVisual.toggleAttribute('data-paused');
    const label = paused ? '播放首屏动效' : '暂停首屏动效';
    heroMotionToggle.setAttribute('aria-label', label);
    heroMotionToggle.title = label;
    heroMotionToggle.querySelector('use').setAttribute('href', paused ? '#play' : '#pause');
    sync();
  });
  heroVisual.setAttribute('data-motion-ready', '');
  heroMotionToggle.hidden = false;
  sync();
}

const journey = document.querySelector('.journey');
const artboard = document.querySelector('.hero-artboard');
const journeyOutput = document.querySelector('#journey-output');
function showJourneyStep(input) {
  artboard.dataset.stage = input.value;
  journeyOutput.querySelector('span').textContent = input.dataset.note;
  journeyOutput.querySelector('use').setAttribute('href', '#' + input.dataset.icon);
}
journey.addEventListener('change', event => showJourneyStep(event.target));
showJourneyStep(journey.querySelector(':checked'));
journey.hidden = false;

const nav = document.querySelector('#main-nav');
const menuToggle = document.querySelector('.menu-toggle');
function setMenu(open) {
  nav.classList.toggle('is-open', open);
  menuToggle.setAttribute('aria-expanded', String(open));
  menuToggle.setAttribute('aria-label', open ? '关闭导航' : '打开导航');
  menuToggle.querySelector('use').setAttribute('href', open ? '#close' : '#menu');
}
document.documentElement.classList.add('menu-ready');
menuToggle.hidden = false;
menuToggle.addEventListener('click', () => setMenu(!nav.classList.contains('is-open')));
nav.addEventListener('click', event => {
  if (event.target.closest('a')) setMenu(false);
});
document.addEventListener('pointerdown', event => {
  if (!event.target.closest('.masthead') && nav.classList.contains('is-open')) setMenu(false);
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && nav.classList.contains('is-open')) {
    setMenu(false);
    menuToggle.focus();
  }
});
matchMedia('(max-width: 47rem)').addEventListener('change', () => setMenu(false));

if ('IntersectionObserver' in window) {
  const observer = new IntersectionObserver(entries => {
    for (const { target, isIntersecting } of entries) {
      if (isIntersecting) {
        target.setAttribute('data-motion-revealed', '');
        observer.unobserve(target);
      }
    }
  }, { threshold: 0.12 });
  const revealTargets = '.intro, #feature-workbench .slide, .enterprise-main, .enterprise .slide, .case-card > figure, .case-copy, .demo-aside, .sim';
  document.querySelectorAll(revealTargets).forEach(target => observer.observe(target));

  const links = [...document.querySelectorAll('.nav a[href^="#"]')];
  const sections = links.map(link => document.getElementById(link.hash.slice(1)));
  let locationObserver;
  function trackReadingPosition() {
    locationObserver?.disconnect();
    const line = Math.round(innerHeight * .27);
    function markSection() {
      const index = sections.findIndex(section => {
        const { top, bottom } = section.getBoundingClientRect();
        return top <= line && bottom > line;
      });
      links.forEach((link, i) => {
        if (i === index) link.setAttribute('aria-current', 'location');
        else link.removeAttribute('aria-current');
      });
    }
    locationObserver = new IntersectionObserver(markSection, {
      rootMargin: `-${line}px 0px -${Math.max(0, innerHeight - line - 1)}px 0px`
    });
    sections.forEach(section => locationObserver.observe(section));
    markSection();
  }
  trackReadingPosition();
  window.addEventListener('resize', trackReadingPosition);
}

function connectTabs(list, verticalQuery) {
  const tabs = [...list.querySelectorAll('[role="tab"]')];
  const panels = tabs.map(tab => document.getElementById(tab.getAttribute('aria-controls')));
  function select(index) {
    const previous = tabs.findIndex(tab => tab.getAttribute('aria-selected') === 'true');
    if (index === previous) return;
    panels[index].style.setProperty('--slide-from', index > previous ? '1.3rem' : '-1.3rem');
    tabs.forEach((tab, i) => {
      const active = i === index;
      tab.setAttribute('aria-selected', String(active));
      tab.tabIndex = active ? 0 : -1;
      panels[i].hidden = !active;
      panels[i].toggleAttribute('data-animate', active);
    });
    if (list.scrollWidth > list.clientWidth) {
      const bounds = list.getBoundingClientRect();
      const tabBounds = tabs[index].getBoundingClientRect();
      if (tabBounds.left < bounds.left) list.scrollLeft += tabBounds.left - bounds.left;
      else if (tabBounds.right > bounds.right) list.scrollLeft += tabBounds.right - bounds.right;
    }
  }
  tabs.forEach((tab, i) => tab.addEventListener('click', () => select(i)));
  list.addEventListener('keydown', event => {
    const index = tabs.indexOf(event.target);
    if (index < 0) return;
    const vertical = verticalQuery?.matches;
    const destinations = {
      [vertical ? 'ArrowUp' : 'ArrowLeft']: (index - 1 + tabs.length) % tabs.length,
      [vertical ? 'ArrowDown' : 'ArrowRight']: (index + 1) % tabs.length,
      Home: 0, End: tabs.length - 1
    };
    if (!(event.key in destinations)) return;
    event.preventDefault();
    const next = destinations[event.key];
    select(next);
    tabs[next].focus({ preventScroll: true });
  });
  function orient() {
    list.setAttribute('aria-orientation', verticalQuery?.matches ? 'vertical' : 'horizontal');
  }
  verticalQuery?.addEventListener('change', orient);
  orient();
  list.hidden = false;
  return select;
}
connectTabs(document.querySelector('#product-tabs'), matchMedia('(min-width: 58.001rem)'));
const selectGalleryCase = connectTabs(document.querySelector('#case-tabs'));

const lightbox = document.querySelector('#lightbox');
const fullImage = lightbox.querySelector('img');
const previewTitle = lightbox.querySelector('#lightbox-title');
const caseShots = [...document.querySelectorAll('.case-shot')];
const casePager = document.querySelector('#case-pager');
const previewSize = document.querySelector('#preview-size');
const previewCanvas = document.querySelector('.preview-canvas');
function setOriginalSize(original) {
  lightbox.classList.toggle('original-size', original);
  previewSize.textContent = original ? '适应窗口' : '原图';
  previewCanvas.scrollTo(0, 0);
}
previewSize.addEventListener('click', () => setOriginalSize(!lightbox.classList.contains('original-size')));
let caseIndex = -1;
function displayPreview(button) {
  setOriginalSize(false);
  const thumbnail = button.querySelector('img');
  fullImage.width = thumbnail.naturalWidth || Number(thumbnail.getAttribute('width'));
  fullImage.height = thumbnail.naturalHeight || Number(thumbnail.getAttribute('height'));
  fullImage.src = thumbnail.currentSrc || thumbnail.src;
  fullImage.alt = thumbnail.alt;
  previewTitle.textContent = button.closest('figure').querySelector('figcaption').firstChild.textContent.trim();
  caseIndex = caseShots.indexOf(button);
  casePager.hidden = caseIndex < 0;
  if (caseIndex >= 0) document.querySelector('#case-position').textContent = `${caseIndex + 1} / ${caseShots.length}`;
}
let openedFromGallery = false;
function openPreview(imageButton, trigger) {
  openedFromGallery = trigger.classList.contains('case-shot');
  const source = trigger.getBoundingClientRect();
  displayPreview(imageButton);
  lightbox.showModal();
  if (!reducedMotion.matches) {
    const dest = lightbox.getBoundingClientRect();
    const dx = source.left + source.width / 2 - dest.left - dest.width / 2;
    const dy = source.top + source.height / 2 - dest.top - dest.height / 2;
    const scale = Math.min(1, Math.max(.38, source.width / dest.width));
    lightbox.animate([
      { transform: 'translate(' + dx + 'px,' + dy + 'px) scale(' + scale + ')', opacity: .55 },
      { transform: 'none', opacity: 1 }
    ], { duration: 370, easing: 'cubic-bezier(.18,.8,.22,1)' });
  }
}
for (const button of document.querySelectorAll('[data-preview]')) {
  button.addEventListener('click', () => openPreview(button, button));
}
lightbox.addEventListener('close', () => {
  if (openedFromGallery && caseIndex >= 0) {
    selectGalleryCase(caseIndex);
    caseShots[caseIndex].focus({ preventScroll: true });
  }
});
function changeCase(direction) {
  if (caseIndex < 0) return;
  const next = (caseIndex + direction + caseShots.length) % caseShots.length;
  displayPreview(caseShots[next]);
  if (!reducedMotion.matches) {
    fullImage.getAnimations().forEach(animation => animation.cancel());
    fullImage.animate([{ opacity: .3, transform: `translateX(${direction * 18}px)` }, { opacity: 1, transform: 'none' }],
      { duration: 300, easing: 'ease-out' });
  }
}
casePager.addEventListener('click', event => {
  const button = event.target.closest('[data-direction]');
  if (button) changeCase(Number(button.dataset.direction));
});
lightbox.addEventListener('keydown', event => {
  if (caseIndex < 0 || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
  event.preventDefault();
  changeCase(event.key === 'ArrowRight' ? 1 : -1);
});

const scenarios = {
  operations: {
    title: '运营周报',
    steps: [
      ['收集示例报表', '汇总本周和上周的渠道数据'],
      ['整理指标趋势', '计算对照变化，归纳关键趋势'],
      ['查找异常指标', '列出需要说明的波动和待核对项'],
      ['生成周报草稿', '汇总图表、说明与下周行动'],
      ['负责人确认', '核对指标口径与周报结论'],
      ['交付周报', '输出已确认的周报与行动清单']
    ],
    groups: [[0], [1, 2], [3], [4], [5]], review: 4, approvers: 1,
    output: '运营周报已通过模拟审核，已整理趋势摘要、异常说明和下周行动清单。'
  },
  knowledge: {
    title: '入职知识包',
    steps: [
      ['收集团队资料', '读取制度文档、培训材料与常见问答'],
      ['编排首周清单', '按入职第一周的工作顺序整理任务'],
      ['归纳常见问答', '标出来源不一致、需要确认的条目'],
      ['生成知识包草稿', '汇总入职指南、FAQ 与首周清单'],
      ['团队负责人确认', '核对制度口径与负责人信息'],
      ['交付入职知识包', '整理已确认的资料和清单']
    ],
    groups: [[0], [1, 2], [3], [4], [5]], review: 4, approvers: 1,
    output: '入职指南、FAQ 和首周清单已完成模拟确认。'
  },
  creative: {
    title: '品牌活动物料',
    steps: [
      ['接收活动简报', '核对参考图、使用渠道及画幅要求'],
      ['制作竖版海报', '按竖版尺寸安排主视觉和标题'],
      ['制作横版封面', '调整构图，让同一主题适配横版'],
      ['对照两种版式', '汇总裁切、文字和修改记录'],
      ['品牌负责人确认', '确认画面与活动简报一致'],
      ['交付活动物料', '整理海报、封面与修改版本']
    ],
    groups: [[0], [1, 2], [3], [4], [5]], review: 4, approvers: 1,
    output: '竖版海报和横版封面已通过模拟审核，可查看两种版式的成果示意。'
  },
  review: {
    title: 'PR 审查',
    steps: [
      ['接收 PR', '读取变更摘要与审查范围'],
      ['规范审查', '检查代码风格和团队约定'],
      ['结构审查', '检查改动边界和依赖'],
      ['验证检查', '汇总测试与质量检查'],
      ['人工审核', '汇总三路审查结果后确认'],
      ['交付审查结论', '输出本次审查摘要']
    ],
    groups: [[0], [1, 2, 3], [4], [5]], review: 4, approvers: 1,
    output: '审查摘要已生成。流程演示中的审查记录可回看。'
  },
  delivery: {
    title: '功能交付',
    steps: [
      ['接收需求', '记录目标与验收条件'],
      ['制定方案', '确定实现范围和交付步骤'],
      ['实现功能', '准备变更及交付材料'],
      ['命令校验', '检查交付材料，可以模拟失败'],
      ['双人会签', '两次批准后推进，可退回实现步骤'],
      ['交付结果', '汇总变更与校验记录']
    ],
    groups: [[0], [1], [2], [3], [4], [5]], check: 3, review: 4, approvers: 2, rework: 2,
    output: '两次模拟审批均已通过，交付摘要已生成。'
  },
  hotfix: {
    title: '热修复',
    steps: [
      ['定位缺陷', '整理故障现象和影响范围'],
      ['准备修复', '生成修复方案及校验输入'],
      ['回归门禁', '校验不通过会阻断后续步骤'],
      ['高风险审批', '确认修复范围和风险'],
      ['投递预演', '核对投递参数和结果摘要']
    ],
    groups: [[0], [1], [2], [3], [4]], check: 2, review: 3, approvers: 1, stopOnFailure: true,
    output: 'Dry-Run 已完成。浏览器演示不会执行发布或外部投递。'
  }
};

const run = document.querySelector('#run-demo');
const approve = document.querySelector('#approve');
const sendBack = document.querySelector('#return');
const reject = document.querySelector('#reject');
const retry = document.querySelector('#retry');
const reset = document.querySelector('#reset');
const failureOption = document.querySelector('#failure-option');
const failure = document.querySelector('#simulate-failure');
const timeline = document.querySelector('#timeline');
const scenarioName = document.querySelector('#scenario-name');
const status = document.querySelector('#demo-status');
const simulatorState = document.querySelector('#sim-state');
const log = document.querySelector('#sim-logs');
const result = document.querySelector('#sim-result');
const progress = document.querySelector('#sim-progress');
const resultPreview = document.querySelector('#sim-preview');
function selectedCaseImage() {
  const selected = document.querySelector('[name="scenario"]:checked').value;
  return document.querySelector('#case-' + selected + ' .case-shot');
}
resultPreview.addEventListener('click', () => openPreview(selectedCaseImage(), resultPreview));
const stepLabels = { idle: '待执行', active: '执行中', waiting: '待审批', done: '完成', error: '未通过' };

let scenario = scenarios.operations;
let stepElements = [];
let currentGroup = 0;
let approvedCount = 0;
let shouldFail = false;
let timer;

function setStatus(state, message) {
  simulatorState.textContent = state;
  status.textContent = message;
}

function setControls(state) {
  run.hidden = state !== 'ready';
  approve.hidden = state !== 'review';
  reject.hidden = state !== 'review';
  sendBack.hidden = state !== 'review' || scenario.rework === undefined;
  retry.hidden = state !== 'retry';
  reset.hidden = state === 'ready';
  failureOption.hidden = state !== 'ready' || scenario.check === undefined;
}

function setStep(index, state) {
  const element = stepElements[index];
  element.dataset.state = state;
  element.lastElementChild.textContent = stepLabels[state];
  progress.value = stepElements.filter(step => step.dataset.state === 'done').length;
  progress.setAttribute('aria-valuetext', '已完成 ' + progress.value + ' / ' + progress.max + ' 步');
}

function addLog(message) {
  const item = document.createElement('li');
  item.textContent = message;
  log.prepend(item);
  if (log.children.length > 6) log.lastElementChild.remove();
}

function showInitialState() {
  clearTimeout(timer);
  currentGroup = 0;
  approvedCount = 0;
  failure.checked = scenario.stopOnFailure === true;
  scenarioName.textContent = scenario.title;
  log.replaceChildren();
  result.hidden = true;
  resultPreview.hidden = true;
  progress.max = scenario.steps.length;
  stepElements = scenario.steps.map(([title, detail]) => {
    const item = document.createElement('li');
    const copy = document.createElement('span');
    const label = document.createElement('strong');
    const description = document.createElement('small');
    const state = document.createElement('span');
    label.textContent = title;
    description.textContent = detail;
    state.className = 'step-state';
    copy.append(label, description);
    item.append(copy, state);
    return item;
  });
  timeline.replaceChildren(...stepElements);
  stepElements.forEach((_, index) => setStep(index, 'idle'));
  addLog('运行后，步骤进度、校验和审批会显示在这里。');
  setControls('ready');
  setStatus('等待运行', '点击「运行流程」开始。');
}

function moveFocus(button, initiatedHere) {
  if (initiatedHere || document.activeElement === document.body) button.focus({ preventScroll: true });
}

function execute(groupIndex) {
  currentGroup = groupIndex;
  const group = scenario.groups[groupIndex];
  if (!group) {
    setControls('finished');
    setStatus('已完成', '全部步骤已完成，可重置后再次体验。');
    result.hidden = false;
    result.textContent = scenario.output;
    resultPreview.hidden = !selectedCaseImage();
    addLog('流程演示完成。');
    return;
  }

  if (group.includes(scenario.review)) {
    setStep(scenario.review, 'waiting');
    approve.textContent = scenario.approvers === 1 ? '通过审核' : `第 ${approvedCount + 1} 人批准`;
    setControls('review');
    setStatus('等待审批', scenario.approvers === 1 ? '请通过或拒绝本次审核。' : '待两位审批人分别通过，或退回实现步骤。');
    addLog('到达人工审核，等待审批决定。');
    moveFocus(approve, false);
    return;
  }

  const names = group.map(index => scenario.steps[index][0]).join('、');
  setControls('running');
  group.forEach(index => setStep(index, 'active'));
  setStatus('运行中', group.length > 1 ? `并行执行 ${names}。` : `正在执行 ${names}。`);
  addLog(group.length > 1 ? `并行启动：${names}。` : `${names}开始。`);
  timer = setTimeout(() => {
    if (shouldFail && group.includes(scenario.check)) {
      shouldFail = false;
      setStep(scenario.check, 'error');
      setControls(scenario.stopOnFailure ? 'finished' : 'retry');
      const message = scenario.stopOnFailure ? '回归门禁未通过，审批和投递预演均未开始。' : '首次命令校验未通过，后续审批已暂停，可重试。';
      setStatus('门禁阻断', message);
      addLog(message);
      moveFocus(scenario.stopOnFailure ? reset : retry, false);
      return;
    }
    group.forEach(index => setStep(index, 'done'));
    addLog(group.length > 1 ? `${group.length} 项并行结果已汇总。` : `${names}完成。`);
    execute(groupIndex + 1);
  }, reducedMotion.matches ? 0 : group.length > 1 ? 860 : 405);
}

run.addEventListener('click', () => {
  shouldFail = failure.checked;
  log.replaceChildren();
  execute(0);
});
retry.addEventListener('click', () => execute(currentGroup));
approve.addEventListener('click', () => {
  approvedCount += 1;
  if (approvedCount < scenario.approvers) {
    approve.textContent = '第 2 人批准';
    setStatus('等待会签', '第一位审批人已通过，等待第二位审批人。');
    addLog('第一位审批人已批准。');
    return;
  }
  setStep(scenario.review, 'done');
  addLog('人工审核已通过。');
  execute(currentGroup + 1);
});
sendBack.addEventListener('click', () => {
  approvedCount = 0;
  for (let index = scenario.rework; index < stepElements.length; index += 1) setStep(index, 'idle');
  addLog('审批人退回到实现功能节点，重新进行实现和校验。');
  execute(scenario.groups.findIndex(group => group.includes(scenario.rework)));
});
reject.addEventListener('click', () => {
  setStep(scenario.review, 'error');
  setControls('finished');
  setStatus('已拒绝', '人工审核拒绝了本次运行，下游步骤未开始。');
  addLog('审批拒绝，流程已停止。');
  moveFocus(reset, true);
});
reset.addEventListener('click', () => {
  showInitialState();
  moveFocus(run, true);
});
for (const option of document.querySelectorAll('[name="scenario"]')) {
  option.addEventListener('change', () => {
    scenario = scenarios[option.value];
    showInitialState();
  });
}
for (const link of document.querySelectorAll('[data-start-demo]')) {
  link.addEventListener('click', event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const value = link.dataset.startDemo || document.querySelector('[name="scenario"]:checked').value;
    const option = document.querySelector('[name="scenario"][value="' + value + '"]');
    option.checked = true;
    scenario = scenarios[value];
    showInitialState();
    run.click();
  });
}
scenario = scenarios[document.querySelector('[name="scenario"]:checked').value];
showInitialState();
