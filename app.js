'use strict';

const APP_VERSION = '1.0.0-demo';
const DB_NAME = 'regulaCranDemoDB';
const DB_VERSION = 1;
const STORE_NAME = 'state';
const STATE_KEY = 'regula-cran-state';

const ROLE_LABELS = {
  medico: 'Médico solicitante',
  regulador: 'Regulador',
  recepcao: 'Recepção',
  profissional: 'Profissional do CRAN',
  admin: 'Administrador / Auditor'
};

const SPECIALTIES = ['Fisioterapia', 'Nutrição', 'Psicologia'];

const STATUS = {
  draft: ['Rascunho', 'neutral'],
  sent: ['Enviado', 'info'],
  analysis: ['Em análise', 'warning'],
  complement: ['Aguardando complementação', 'warning'],
  approved: ['Aprovado', 'success'],
  queue: ['Fila de espera', 'info'],
  called: ['Convocado', 'warning'],
  scheduled: ['Agendado', 'success'],
  treatment: ['Em tratamento', 'success'],
  completed: ['Concluído', 'neutral'],
  rejected: ['Negado', 'danger'],
  cancelled: ['Cancelado', 'danger'],
  blocked: ['Bloqueado por faltas', 'danger']
};

const NAV_BY_ROLE = {
  medico: [
    ['dashboard', '▦', 'Visão geral'],
    ['new-request', '＋', 'Nova solicitação'],
    ['my-requests', '📄', 'Minhas solicitações']
  ],
  regulador: [
    ['dashboard', '▦', 'Visão geral'],
    ['regulation', '⚖', 'Central de regulação'],
    ['queue', '☷', 'Filas classificadas']
  ],
  recepcao: [
    ['dashboard', '▦', 'Visão geral'],
    ['queue', '☷', 'Filas classificadas'],
    ['scheduling', '▣', 'Grade e convocação']
  ],
  profissional: [
    ['dashboard', '▦', 'Visão geral'],
    ['treatments', '✓', 'Meus atendimentos']
  ],
  admin: [
    ['dashboard', '▦', 'Visão geral'],
    ['regulation', '⚖', 'Central de regulação'],
    ['queue', '☷', 'Filas classificadas'],
    ['scheduling', '▣', 'Grade e convocação'],
    ['treatments', '✓', 'Atendimentos'],
    ['reports', '◫', 'Relatórios'],
    ['audit', '◉', 'Auditoria'],
    ['data', '⚙', 'Dados da demonstração']
  ]
};

let appState = null;
let currentRole = sessionStorage.getItem('regulaCranRole') || null;
let currentPage = 'dashboard';
let deferredInstallPrompt = null;
let toastTimer = null;

const $ = (selector, parent = document) => parent.querySelector(selector);
const $$ = (selector, parent = document) => [...parent.querySelectorAll(selector)];

function esc(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function uid(prefix = 'id') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function isoDate(date = new Date()) {
  const copy = new Date(date);
  copy.setMinutes(copy.getMinutes() - copy.getTimezoneOffset());
  return copy.toISOString().slice(0, 10);
}

function isoDateTime(date = new Date()) {
  return new Date(date).toISOString();
}

function dateDaysAgo(days) {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() - days);
  return isoDate(d);
}

function formatDate(value) {
  if (!value) return 'Não informado';
  const date = new Date(`${String(value).slice(0, 10)}T12:00:00`);
  return Number.isNaN(date.getTime()) ? esc(value) : date.toLocaleDateString('pt-BR');
}

function formatDateTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? esc(value) : date.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
}

function daysBetween(from, to = new Date()) {
  if (!from) return 0;
  const start = new Date(`${String(from).slice(0, 10)}T12:00:00`);
  const end = to instanceof Date ? new Date(to) : new Date(`${String(to).slice(0, 10)}T12:00:00`);
  start.setHours(12, 0, 0, 0);
  end.setHours(12, 0, 0, 0);
  return Math.max(0, Math.floor((end - start) / 86400000));
}

function ageFromDob(dob) {
  if (!dob) return null;
  const birth = new Date(`${dob}T12:00:00`);
  const today = new Date();
  let age = today.getFullYear() - birth.getFullYear();
  const month = today.getMonth() - birth.getMonth();
  if (month < 0 || (month === 0 && today.getDate() < birth.getDate())) age--;
  return age;
}

function statusBadge(status) {
  const [label, tone] = STATUS[status] || [status, 'neutral'];
  return `<span class="badge badge-${tone}">${esc(label)}</span>`;
}

function priorityBadge(priority) {
  const p = priority || 'P3';
  return `<span class="badge badge-${p.toLowerCase()}">${p}</span>`;
}

function urgencyPoints(value) {
  return ({ high: 100, medium: 60, low: 20 })[value] || 0;
}

function windowPoints(value) {
  return ({ critical: 100, subacute: 50, chronic: 20 })[value] || 0;
}

function legalPoints(flags = [], dob = '') {
  const age = ageFromDob(dob);
  const high = flags.includes('pcd') || (age !== null && (age >= 80 || age <= 6));
  if (high) return 50;
  const medium = flags.includes('pregnant') || flags.includes('lactating') || (age !== null && age >= 60 && age <= 79);
  return medium ? 30 : 0;
}

function waitingPoints(request) {
  if (!request.queueSince) return 0;
  const frozenStatuses = ['completed', 'rejected', 'cancelled'];
  const end = frozenStatuses.includes(request.status) && request.closedAt ? new Date(request.closedAt) : new Date();
  return daysBetween(request.queueSince, end) * (appState?.settings?.dailyWaitingPoints || 1);
}

function scoreOf(request) {
  return urgencyPoints(request.urgency) + windowPoints(request.window) + legalPoints(request.legalFlags, request.patient?.dob) + waitingPoints(request);
}

function suggestedPriority(request) {
  if (request.emergency === true) return 'P0';
  if (request.urgency === 'high' && request.window === 'critical') return 'P1';
  if (request.urgency === 'high' || request.urgency === 'medium' || scoreOf(request) >= 150) return 'P2';
  return 'P3';
}

function effectivePriority(request) {
  return request.regulatorPriority || suggestedPriority(request);
}

function priorityOrder(priority) {
  return ({ P0: 0, P1: 1, P2: 2, P3: 3 })[priority] ?? 9;
}

function requestSort(a, b) {
  const p = priorityOrder(effectivePriority(a)) - priorityOrder(effectivePriority(b));
  if (p !== 0) return p;
  const scoreDiff = scoreOf(b) - scoreOf(a);
  if (scoreDiff !== 0) return scoreDiff;
  return new Date(a.queueSince || a.createdAt) - new Date(b.queueSince || b.createdAt);
}

function makeProtocol(index = 0) {
  const year = new Date().getFullYear();
  const number = String((appState?.sequence || 1000) + index).padStart(6, '0');
  return `CRAN-${year}-${number}`;
}

function showToast(message) {
  const toast = $('#toast');
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 3200);
}

function logAction(action, details, requestId = null) {
  appState.logs.unshift({
    id: uid('log'),
    createdAt: isoDateTime(),
    role: currentRole || 'sistema',
    actor: ROLE_LABELS[currentRole] || 'Sistema',
    action,
    details,
    requestId
  });
  appState.logs = appState.logs.slice(0, 500);
}

function openDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function loadState() {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get(STATE_KEY);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
    tx.oncomplete = () => db.close();
  });
}

async function saveState() {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(appState, STATE_KEY);
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = () => reject(tx.error);
  });
}

async function clearState() {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(STATE_KEY);
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = () => reject(tx.error);
  });
}

function seedState() {
  const requests = [
    {
      id: 'req_joao', protocol: `CRAN-${new Date().getFullYear()}-001001`, createdAt: `${dateDaysAgo(4)}T13:20:00.000Z`, queueSince: dateDaysAgo(4),
      patient: { name: 'João Carlos Mendes', cpf: '123.456.789-00', cns: '700 0000 0000 001', dob: '1964-03-18', phone: '(64) 99911-1001' },
      ubs: 'UBS 201', doctor: 'Dra. Ana Ribeiro', specialty: 'Fisioterapia', cid: 'Z98.8',
      clinicalHistory: 'Pós-operatório de reconstrução ligamentar do joelho direito, com redução importante de amplitude de movimento.',
      urgency: 'high', window: 'critical', legalFlags: ['elderly'], emergency: false,
      documents: [{ name: 'laudo-pos-operatorio.pdf', type: 'application/pdf', size: 184200 }],
      status: 'queue', regulatorPriority: 'P1', regulatorNote: 'Janela terapêutica crítica confirmada.',
      lastUpdate: isoDateTime(), createdBy: 'Dra. Ana Ribeiro'
    },
    {
      id: 'req_maria', protocol: `CRAN-${new Date().getFullYear()}-001002`, createdAt: `${dateDaysAgo(170)}T10:00:00.000Z`, queueSince: dateDaysAgo(170),
      patient: { name: 'Maria de Lourdes Silva', cpf: '987.654.321-00', cns: '700 0000 0000 002', dob: '1971-08-02', phone: '(64) 99800-2002' },
      ubs: 'UBS 301', doctor: 'Dr. Paulo Martins', specialty: 'Fisioterapia', cid: 'M54.5',
      clinicalHistory: 'Dor lombar crônica estável, com limitação leve para atividades domésticas.',
      urgency: 'low', window: 'chronic', legalFlags: [], emergency: false,
      documents: [{ name: 'encaminhamento.pdf', type: 'application/pdf', size: 92000 }],
      status: 'queue', regulatorPriority: 'P3', regulatorNote: 'Caso eletivo mantido em fila com acúmulo temporal.',
      lastUpdate: isoDateTime(), createdBy: 'Dr. Paulo Martins'
    },
    {
      id: 'req_lucas', protocol: `CRAN-${new Date().getFullYear()}-001003`, createdAt: `${dateDaysAgo(22)}T09:10:00.000Z`, queueSince: dateDaysAgo(20),
      patient: { name: 'Lucas Henrique Souza', cpf: '222.333.444-55', cns: '700 0000 0000 003', dob: '2021-05-11', phone: '(64) 99770-3003' },
      ubs: 'UBS 302', doctor: 'Dra. Carla Nunes', specialty: 'Nutrição', cid: 'R63.4',
      clinicalHistory: 'Perda ponderal recente e seletividade alimentar, com necessidade de avaliação nutricional prioritária.',
      urgency: 'medium', window: 'subacute', legalFlags: ['child'], emergency: false,
      documents: [{ name: 'curva-crescimento.pdf', type: 'application/pdf', size: 112000 }],
      status: 'approved', regulatorPriority: 'P2', regulatorNote: 'Primeira infância e alteração ponderal documentada.',
      lastUpdate: isoDateTime(), createdBy: 'Dra. Carla Nunes'
    },
    {
      id: 'req_renata', protocol: `CRAN-${new Date().getFullYear()}-001004`, createdAt: `${dateDaysAgo(2)}T15:40:00.000Z`, queueSince: null,
      patient: { name: 'Renata Alves Rocha', cpf: '555.666.777-88', cns: '700 0000 0000 004', dob: '1992-12-03', phone: '(64) 99660-4004' },
      ubs: 'UBS 303', doctor: 'Dr. Henrique Lima', specialty: 'Psicologia', cid: 'F41.1',
      clinicalHistory: 'Ansiedade com prejuízo funcional e piora nas últimas semanas. Sem indicador de emergência no momento.',
      urgency: 'medium', window: 'subacute', legalFlags: [], emergency: false,
      documents: [{ name: 'relatorio-clinico.pdf', type: 'application/pdf', size: 140000 }],
      status: 'sent', regulatorPriority: null, regulatorNote: '',
      lastUpdate: isoDateTime(), createdBy: 'Dr. Henrique Lima'
    },
    {
      id: 'req_celia', protocol: `CRAN-${new Date().getFullYear()}-001005`, createdAt: `${dateDaysAgo(8)}T12:30:00.000Z`, queueSince: null,
      patient: { name: 'Célia Barbosa Ferreira', cpf: '111.222.333-44', cns: '700 0000 0000 005', dob: '1940-01-25', phone: '(64) 99550-5005' },
      ubs: 'UBS 304', doctor: 'Dra. Ana Ribeiro', specialty: 'Nutrição', cid: 'E46',
      clinicalHistory: 'Risco nutricional, mas o laudo anexado não informa peso atual nem evolução ponderal.',
      urgency: 'high', window: 'subacute', legalFlags: ['elderly80'], emergency: false,
      documents: [{ name: 'encaminhamento-incompleto.pdf', type: 'application/pdf', size: 81000 }],
      status: 'complement', regulatorPriority: 'P2', regulatorNote: 'Complementar peso, altura e perda ponderal nos últimos 6 meses.',
      lastUpdate: isoDateTime(), createdBy: 'Dra. Ana Ribeiro'
    },
    {
      id: 'req_eduardo', protocol: `CRAN-${new Date().getFullYear()}-001006`, createdAt: `${dateDaysAgo(50)}T08:15:00.000Z`, queueSince: dateDaysAgo(48),
      patient: { name: 'Eduardo Pereira Costa', cpf: '444.555.666-77', cns: '700 0000 0000 006', dob: '1986-06-17', phone: '(64) 99440-6006' },
      ubs: 'UBS 301', doctor: 'Dr. Paulo Martins', specialty: 'Psicologia', cid: 'F43.2',
      clinicalHistory: 'Sintomas emocionais persistentes com impacto ocupacional moderado.',
      urgency: 'medium', window: 'chronic', legalFlags: ['pcd'], emergency: false,
      documents: [{ name: 'relatorio-ubs.pdf', type: 'application/pdf', size: 103000 }],
      status: 'treatment', regulatorPriority: 'P2', regulatorNote: 'Prioridade confirmada após análise regulatória.',
      lastUpdate: isoDateTime(), createdBy: 'Dr. Paulo Martins', planId: 'plan_eduardo'
    }
  ];

  const plan = {
    id: 'plan_eduardo', requestId: 'req_eduardo', specialty: 'Psicologia', professional: 'Psicóloga Mariana Lopes',
    totalSessions: 10, frequency: 1, weekdays: ['Quinta-feira'], time: '14:00', startDate: dateDaysAgo(21),
    status: 'active', consecutiveAbsences: 0, outcome: null, createdAt: isoDateTime(),
    sessions: Array.from({ length: 10 }, (_, i) => ({
      number: i + 1,
      date: isoDate(new Date(new Date(`${dateDaysAgo(21)}T12:00:00`).getTime() + i * 7 * 86400000)),
      status: i < 3 ? 'present' : 'planned', note: i < 3 ? 'Sessão realizada.' : ''
    }))
  };

  return {
    version: APP_VERSION,
    sequence: 1007,
    settings: { dailyWaitingPoints: 1, maxConsecutiveAbsences: 2 },
    requests,
    plans: [plan],
    logs: [
      { id: uid('log'), createdAt: isoDateTime(), role: 'sistema', actor: 'Sistema', action: 'Demonstração iniciada', details: 'Dados fictícios carregados no banco local.', requestId: null }
    ]
  };
}

async function initialize() {
  $('#today-label').textContent = new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long' });
  try {
    appState = await loadState();
    if (!appState) {
      appState = seedState();
      await saveState();
    }
  } catch (error) {
    console.error(error);
    alert('Não foi possível abrir o banco local do navegador. Tente utilizar Chrome, Edge ou Firefox atualizado.');
    return;
  }

  bindGlobalEvents();
  setupPwa();

  if (currentRole) enterApp(currentRole);
  else showLogin();
}

function bindGlobalEvents() {
  $('#login-btn').addEventListener('click', () => enterApp($('#demo-profile').value));
  $('#logout-btn').addEventListener('click', () => {
    currentRole = null;
    sessionStorage.removeItem('regulaCranRole');
    $('#app-shell').classList.add('hidden');
    showLogin();
  });
  $('#menu-toggle').addEventListener('click', () => $('#sidebar').classList.toggle('open'));
  $('#nav-menu').addEventListener('click', event => {
    const button = event.target.closest('[data-page]');
    if (!button) return;
    navigate(button.dataset.page);
    $('#sidebar').classList.remove('open');
  });
  $('#page-content').addEventListener('click', handlePageClick);
  $('#page-content').addEventListener('submit', handlePageSubmit);
  $('#page-content').addEventListener('input', handlePageInput);
  $('#modal-body').addEventListener('click', handleModalClick);
  $('#install-btn').addEventListener('click', async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    $('#install-btn').classList.add('hidden');
  });
}

function setupPwa() {
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('./sw.js').catch(console.error);
  }
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    deferredInstallPrompt = event;
    $('#install-btn').classList.remove('hidden');
  });
}

function showLogin() {
  $('#login-screen').classList.remove('hidden');
}

function enterApp(role) {
  currentRole = role;
  sessionStorage.setItem('regulaCranRole', role);
  $('#login-screen').classList.add('hidden');
  $('#app-shell').classList.remove('hidden');
  $('#profile-name').textContent = ROLE_LABELS[role];
  $('#profile-avatar').textContent = ROLE_LABELS[role].charAt(0);
  buildNavigation();
  navigate('dashboard');
}

function buildNavigation() {
  $('#nav-menu').innerHTML = (NAV_BY_ROLE[currentRole] || []).map(([page, icon, label]) => `
    <button class="nav-item" data-page="${page}">
      <span class="nav-icon">${icon}</span>
      <span>${esc(label)}</span>
    </button>
  `).join('');
}

function navigate(page) {
  const available = (NAV_BY_ROLE[currentRole] || []).some(item => item[0] === page);
  currentPage = available ? page : 'dashboard';
  $$('.nav-item').forEach(item => item.classList.toggle('active', item.dataset.page === currentPage));
  renderPage();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function setTitle(title) {
  $('#page-title').textContent = title;
}

function renderPage() {
  const renderers = {
    dashboard: renderDashboard,
    'new-request': renderNewRequest,
    'my-requests': renderMyRequests,
    regulation: renderRegulation,
    queue: renderQueue,
    scheduling: renderScheduling,
    treatments: renderTreatments,
    reports: renderReports,
    audit: renderAudit,
    data: renderDataManagement
  };
  (renderers[currentPage] || renderDashboard)();
}

function dashboardStats() {
  const total = appState.requests.length;
  const pending = appState.requests.filter(r => ['sent', 'analysis', 'complement'].includes(r.status)).length;
  const inQueue = appState.requests.filter(r => ['approved', 'queue', 'called'].includes(r.status)).length;
  const treatment = appState.requests.filter(r => ['scheduled', 'treatment', 'blocked'].includes(r.status)).length;
  return { total, pending, inQueue, treatment };
}

function renderDashboard() {
  setTitle('Visão geral');
  const stats = dashboardStats();
  const queue = appState.requests.filter(r => ['approved', 'queue', 'called'].includes(r.status)).sort(requestSort);
  const activePlans = appState.plans.filter(p => ['active', 'blocked'].includes(p.status));
  const oldest = queue.sort((a, b) => daysBetween(b.queueSince) - daysBetween(a.queueSince))[0];

  const roleIntro = {
    medico: 'Envie solicitações completas e acompanhe cada etapa da análise regulatória.',
    regulador: 'Analise documentação, confirme prioridades e mantenha a fila clínica auditável.',
    recepcao: 'Convoque pacientes, organize pacotes de sessões e libere vagas com agilidade.',
    profissional: 'Registre sessões, faltas e o desfecho obrigatório de cada plano terapêutico.',
    admin: 'Acompanhe toda a operação, indicadores, auditoria e dados da demonstração.'
  }[currentRole];

  $('#page-content').innerHTML = `
    <section class="hero">
      <div>
        <p class="eyebrow">AMBIENTE DE DEMONSTRAÇÃO</p>
        <h3>Olá, ${esc(ROLE_LABELS[currentRole])}.</h3>
        <p>${esc(roleIntro)}</p>
      </div>
      <div class="hero-badge">
        <strong>${stats.total}</strong>
        <span>SOLICITAÇÕES FICTÍCIAS</span>
      </div>
    </section>

    <section class="stats-grid">
      ${statCard('📄', stats.total, 'Solicitações cadastradas', 'Base local')}
      ${statCard('⚖', stats.pending, 'Aguardando regulação', 'Exigem análise')}
      ${statCard('☷', stats.inQueue, 'Na fila ou aprovadas', 'Score dinâmico')}
      ${statCard('✓', stats.treatment, 'Em acompanhamento', `${activePlans.length} planos ativos`)}
    </section>

    <section class="grid-2">
      <article class="card">
        <div class="card-header">
          <div><h3>Próximos da fila</h3><p>Ordem calculada por prioridade, score e tempo.</p></div>
          ${(currentRole === 'regulador' || currentRole === 'recepcao' || currentRole === 'admin') ? '<button class="btn btn-secondary" data-go="queue">Ver fila completa</button>' : ''}
        </div>
        <div class="table-wrap">
          ${queue.length ? `<table><thead><tr><th>#</th><th>Paciente</th><th>Serviço</th><th>Prioridade</th><th>Score</th></tr></thead><tbody>
            ${queue.slice(0, 5).map((r, i) => `<tr>
              <td><span class="rank">${i + 1}</span></td>
              <td><span class="patient-name">${esc(r.patient.name)}</span><span class="secondary">${esc(r.protocol)}</span></td>
              <td>${esc(r.specialty)}</td>
              <td>${priorityBadge(effectivePriority(r))}</td>
              <td><span class="score">${scoreOf(r)}</span></td>
            </tr>`).join('')}
          </tbody></table>` : emptyState('Nenhuma solicitação em fila', 'As solicitações aprovadas aparecerão aqui.')}
        </div>
      </article>

      <article class="card">
        <div class="card-header"><div><h3>Resumo operacional</h3><p>Indicadores importantes desta demonstração.</p></div></div>
        <div class="card-body kpi-list">
          <div class="kpi-item"><span>Maior tempo de espera</span><strong>${oldest ? `${daysBetween(oldest.queueSince)} dias — ${esc(oldest.patient.name)}` : 'Sem fila'}</strong></div>
          <div class="kpi-item"><span>Solicitações P1</span><strong>${appState.requests.filter(r => effectivePriority(r) === 'P1' && !['completed','rejected','cancelled'].includes(r.status)).length}</strong></div>
          <div class="kpi-item"><span>Complementações pendentes</span><strong>${appState.requests.filter(r => r.status === 'complement').length}</strong></div>
          <div class="kpi-item"><span>Grades bloqueadas por faltas</span><strong>${appState.plans.filter(p => p.status === 'blocked').length}</strong></div>
          <div class="kpi-item"><span>Regra de espera</span><strong>+${appState.settings.dailyWaitingPoints} ponto/dia</strong></div>
        </div>
      </article>
    </section>
  `;
}

function statCard(icon, value, label, trend) {
  return `<article class="stat-card">
    <div class="stat-top"><span class="stat-icon">${icon}</span><span class="trend">${esc(trend)}</span></div>
    <span class="value">${value}</span><span class="label">${esc(label)}</span>
  </article>`;
}

function emptyState(title, text) {
  return `<div class="empty-state"><strong>${esc(title)}</strong><span>${esc(text)}</span></div>`;
}

function renderNewRequest() {
  setTitle('Nova solicitação');
  $('#page-content').innerHTML = `
    <form id="request-form" class="grid-2" autocomplete="off">
      <div class="card">
        <div class="card-header"><div><h3>Pedido de regulação</h3><p>Preencha os dados fictícios para testar o fluxo.</p></div></div>
        <div class="card-body">
          <section class="form-section">
            <h3>1. Identificação do paciente</h3>
            <p>Não utilize dados reais nesta demonstração local.</p>
            <div class="form-grid three">
              ${field('patientName', 'Nome completo *', 'text', '', 'Ex.: Paciente Demonstração', true, 'full')}
              ${field('cpf', 'CPF *', 'text', '', '000.000.000-00', true)}
              ${field('cns', 'CNS', 'text', '', 'Número do Cartão SUS')}
              ${field('dob', 'Data de nascimento *', 'date', '', '', true)}
              ${field('phone', 'Telefone *', 'text', '', '(64) 99999-9999', true)}
              ${selectField('ubs', 'UBS de origem *', ['UBS 201','UBS 301','UBS 302','UBS 303','UBS 304'], true)}
            </div>
          </section>

          <section class="form-section">
            <h3>2. Informações clínicas</h3>
            <p>A pontuação será uma sugestão e dependerá da confirmação do regulador.</p>
            <div class="form-grid">
              ${selectField('specialty', 'Serviço solicitado *', SPECIALTIES, true)}
              ${field('cid', 'CID / hipótese diagnóstica *', 'text', '', 'Ex.: M54.5', true)}
              ${selectField('urgency', 'Urgência e impacto *', [
                ['high','Alta — 100 pontos'], ['medium','Média — 60 pontos'], ['low','Baixa — 20 pontos']
              ], true)}
              ${selectField('window', 'Janela terapêutica *', [
                ['critical','Crítica, até 30 dias — 100 pontos'], ['subacute','Subaguda, 31 a 90 dias — 50 pontos'], ['chronic','Crônica, acima de 90 dias — 20 pontos']
              ], true)}
              <div class="field full"><label for="clinicalHistory">História clínica e impacto funcional *</label><textarea id="clinicalHistory" name="clinicalHistory" required placeholder="Descreva evolução, limitações, tratamentos realizados e justificativa do encaminhamento."></textarea></div>
              <div class="field full"><label for="previousTreatment">Tratamentos e exames já realizados</label><textarea id="previousTreatment" name="previousTreatment" placeholder="Exames, medicamentos, acompanhamento anterior e resultados."></textarea></div>
            </div>
          </section>

          <section class="form-section">
            <h3>3. Prioridades e segurança</h3>
            <p>Os fatores legais atuam como modificadores e precisam de validação institucional.</p>
            <fieldset>
              <legend>Condições aplicáveis</legend>
              <div class="check-grid">
                ${checkItem('legalFlags', 'pcd', 'Pessoa com deficiência — até 50 pontos')}
                ${checkItem('legalFlags', 'pregnant', 'Gestante — até 30 pontos')}
                ${checkItem('legalFlags', 'lactating', 'Lactante — até 30 pontos')}
                ${checkItem('emergency', 'yes', 'Indicador de emergência / P0')}
              </div>
            </fieldset>
            <div id="emergency-alert" class="alert alert-danger hidden" style="margin-top:12px">Caso P0 não deve permanecer em fila ambulatorial. Na produção, o sistema exibirá o fluxo de urgência definido pela Secretaria de Saúde.</div>
          </section>

          <section class="form-section">
            <h3>4. Documentos</h3>
            <p>Para demonstração, os arquivos ficam no banco local deste navegador.</p>
            <div class="field"><label for="documents">Laudo, receita ou encaminhamento *</label><input id="documents" name="documents" type="file" accept=".pdf,.jpg,.jpeg,.png" multiple required><small>Até 3 arquivos de 1 MB cada nesta versão demonstrativa.</small></div>
          </section>

          <div class="action-row right">
            <button type="reset" class="btn btn-secondary">Limpar</button>
            <button type="submit" class="btn btn-primary">Enviar para regulação</button>
          </div>
        </div>
      </div>

      <aside>
        <div class="score-preview">
          <p class="eyebrow" style="color:#a9e4d6;margin-top:0">MEMÓRIA DE CÁLCULO</p>
          <h3>Score provisório</h3>
          <div class="score-total" id="preview-total">0</div>
          <div class="score-lines">
            <div class="score-line"><span>Urgência clínica</span><strong id="preview-urgency">0</strong></div>
            <div class="score-line"><span>Janela terapêutica</span><strong id="preview-window">0</strong></div>
            <div class="score-line"><span>Prioridade legal</span><strong id="preview-legal">0</strong></div>
            <div class="score-line"><span>Tempo de espera</span><strong>0</strong></div>
          </div>
          <p class="score-note">O tempo começa a contar após a aprovação. A classificação definitiva será confirmada pelo regulador.</p>
        </div>
      </aside>
    </form>
  `;
  updateScorePreview();
}

function field(name, label, type = 'text', value = '', placeholder = '', required = false, extraClass = '') {
  return `<div class="field ${extraClass}"><label for="${name}">${esc(label)}</label><input id="${name}" name="${name}" type="${type}" value="${esc(value)}" placeholder="${esc(placeholder)}" ${required ? 'required' : ''}></div>`;
}

function selectField(name, label, options, required = false) {
  const normalized = options.map(item => Array.isArray(item) ? item : [item, item]);
  return `<div class="field"><label for="${name}">${esc(label)}</label><select id="${name}" name="${name}" ${required ? 'required' : ''}><option value="">Selecione</option>${normalized.map(([value, text]) => `<option value="${esc(value)}">${esc(text)}</option>`).join('')}</select></div>`;
}

function checkItem(name, value, label) {
  return `<label class="check-item"><input type="checkbox" name="${name}" value="${value}"><span>${esc(label)}</span></label>`;
}

function updateScorePreview() {
  const form = $('#request-form');
  if (!form) return;
  const data = new FormData(form);
  const urgency = urgencyPoints(data.get('urgency'));
  const windowValue = windowPoints(data.get('window'));
  const flags = data.getAll('legalFlags');
  const legal = legalPoints(flags, data.get('dob'));
  $('#preview-urgency').textContent = urgency;
  $('#preview-window').textContent = windowValue;
  $('#preview-legal').textContent = legal;
  $('#preview-total').textContent = urgency + windowValue + legal;
  $('#emergency-alert').classList.toggle('hidden', data.get('emergency') !== 'yes');
}

function renderMyRequests() {
  setTitle('Minhas solicitações');
  const requests = [...appState.requests].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  $('#page-content').innerHTML = `
    <article class="card">
      <div class="card-header">
        <div><h3>Solicitações enviadas</h3><p>Acompanhe análise, complementações, aprovação e tratamento.</p></div>
        <button class="btn btn-primary" data-go="new-request">Nova solicitação</button>
      </div>
      <div class="table-wrap">
        ${requests.length ? `<table><thead><tr><th>Protocolo</th><th>Paciente</th><th>Serviço</th><th>Enviado</th><th>Status</th><th>Ação</th></tr></thead><tbody>
          ${requests.map(r => `<tr>
            <td><strong>${esc(r.protocol)}</strong></td>
            <td><span class="patient-name">${esc(r.patient.name)}</span><span class="secondary">${esc(r.patient.cpf)}</span></td>
            <td>${esc(r.specialty)}</td>
            <td>${formatDate(r.createdAt)}</td>
            <td>${statusBadge(r.status)}</td>
            <td><div class="action-row"><button class="btn btn-secondary" data-view-request="${r.id}">Detalhes</button>${r.status === 'complement' ? `<button class="btn btn-primary" data-complement-request="${r.id}">Responder</button>` : ''}</div></td>
          </tr>`).join('')}
        </tbody></table>` : emptyState('Nenhuma solicitação', 'Crie um pedido para iniciar a demonstração.')}
      </div>
    </article>
  `;
}

function renderRegulation() {
  setTitle('Central de regulação');
  const requests = [...appState.requests].sort((a, b) => {
    const activeOrder = ['sent','analysis','complement','approved','queue','called','scheduled','treatment','blocked','completed','rejected'];
    return activeOrder.indexOf(a.status) - activeOrder.indexOf(b.status) || new Date(b.createdAt) - new Date(a.createdAt);
  });
  $('#page-content').innerHTML = `
    <article class="card">
      <div class="card-header">
        <div><h3>Análise regulatória</h3><p>Confirme a classificação, solicite complementação ou registre decisão.</p></div>
        <span class="badge badge-warning">${requests.filter(r => ['sent','analysis','complement'].includes(r.status)).length} pendentes</span>
      </div>
      <div class="card-body">
        <div class="filters">
          <div class="field"><label>Serviço</label><select id="reg-filter-specialty"><option value="">Todos</option>${SPECIALTIES.map(s => `<option>${s}</option>`).join('')}</select></div>
          <div class="field"><label>Status</label><select id="reg-filter-status"><option value="">Todos</option>${Object.entries(STATUS).map(([v,[l]]) => `<option value="${v}">${l}</option>`).join('')}</select></div>
          <div class="field search-input"><label>Buscar</label><input id="reg-search" placeholder="Paciente, CPF ou protocolo"></div>
        </div>
      </div>
      <div class="table-wrap" id="regulation-table">${regulationTable(requests)}</div>
    </article>
  `;
}

function regulationTable(requests) {
  return requests.length ? `<table><thead><tr><th>Paciente</th><th>Serviço</th><th>Score</th><th>Sugestão</th><th>Status</th><th>Documentos</th><th>Ação</th></tr></thead><tbody>
    ${requests.map(r => `<tr>
      <td><span class="patient-name">${esc(r.patient.name)}</span><span class="secondary">${esc(r.protocol)} · ${esc(r.ubs)}</span></td>
      <td>${esc(r.specialty)}<span class="secondary">CID ${esc(r.cid)}</span></td>
      <td><span class="score">${scoreOf(r)}</span><span class="secondary">${waitingPoints(r)} por espera</span></td>
      <td>${priorityBadge(suggestedPriority(r))}${r.regulatorPriority && r.regulatorPriority !== suggestedPriority(r) ? `<span class="secondary">Confirmado: ${r.regulatorPriority}</span>` : ''}</td>
      <td>${statusBadge(r.status)}</td>
      <td>${r.documents?.length || 0} arquivo(s)</td>
      <td><button class="btn btn-primary" data-regulate="${r.id}">Analisar</button></td>
    </tr>`).join('')}
  </tbody></table>` : emptyState('Nenhum resultado', 'Altere os filtros para visualizar outras solicitações.');
}

function renderQueue() {
  setTitle('Filas classificadas');
  const eligible = appState.requests.filter(r => ['approved','queue','called','scheduled','treatment','blocked'].includes(r.status));
  $('#page-content').innerHTML = `
    <section class="stats-grid">
      ${SPECIALTIES.map(s => statCard(s === 'Fisioterapia' ? '🦿' : s === 'Nutrição' ? '🥗' : '🧠', eligible.filter(r => r.specialty === s && ['approved','queue','called'].includes(r.status)).length, `Fila de ${s}`, `${eligible.filter(r => r.specialty === s && effectivePriority(r) === 'P1').length} P1`)).join('')}
      ${statCard('⏱', eligible.length ? Math.max(...eligible.map(r => waitingPoints(r))) : 0, 'Maior espera em dias', 'Atualização automática')}
    </section>

    <article class="card">
      <div class="card-header">
        <div><h3>Ranking dinâmico</h3><p>A posição é recalculada ao abrir a tela, sem gravar um ponto por dia no banco.</p></div>
        <button class="btn btn-secondary" onclick="window.print()">Imprimir</button>
      </div>
      <div class="card-body">
        <div class="filters">
          <div class="field"><label>Serviço</label><select id="queue-filter-specialty"><option value="">Todos</option>${SPECIALTIES.map(s => `<option>${s}</option>`).join('')}</select></div>
          <div class="field"><label>Prioridade</label><select id="queue-filter-priority"><option value="">Todas</option><option>P1</option><option>P2</option><option>P3</option></select></div>
          <div class="field search-input"><label>Buscar</label><input id="queue-search" placeholder="Paciente ou protocolo"></div>
        </div>
      </div>
      <div class="table-wrap" id="queue-table">${queueTable(eligible)}</div>
    </article>
  `;
}

function queueTable(requests) {
  const sorted = [...requests].sort(requestSort);
  return sorted.length ? `<table><thead><tr><th>Posição</th><th>Paciente</th><th>Serviço</th><th>Prioridade</th><th>Memória do score</th><th>Status</th><th>Ação</th></tr></thead><tbody>
    ${sorted.map((r, i) => `<tr>
      <td><span class="rank">${i + 1}</span></td>
      <td><span class="patient-name">${esc(r.patient.name)}</span><span class="secondary">${esc(r.protocol)} · ${daysBetween(r.queueSince)} dias</span></td>
      <td>${esc(r.specialty)}</td>
      <td>${priorityBadge(effectivePriority(r))}</td>
      <td><span class="score">${scoreOf(r)}</span><span class="secondary">${urgencyPoints(r.urgency)} + ${windowPoints(r.window)} + ${legalPoints(r.legalFlags, r.patient.dob)} + ${waitingPoints(r)}</span></td>
      <td>${statusBadge(r.status)}</td>
      <td><button class="btn btn-secondary" data-view-request="${r.id}">Ver cálculo</button></td>
    </tr>`).join('')}
  </tbody></table>` : emptyState('Fila vazia', 'Nenhum paciente corresponde aos filtros selecionados.');
}

function renderScheduling() {
  setTitle('Grade e convocação');
  const candidates = appState.requests.filter(r => ['approved','queue','called'].includes(r.status)).sort(requestSort);
  const plans = appState.plans.filter(p => ['active','blocked'].includes(p.status));
  $('#page-content').innerHTML = `
    <section class="grid-2">
      <article class="card">
        <div class="card-header"><div><h3>Candidatos para convocação</h3><p>O sistema sugere o próximo paciente compatível.</p></div></div>
        <div class="table-wrap">
          ${candidates.length ? `<table><thead><tr><th>#</th><th>Paciente</th><th>Serviço</th><th>Score</th><th>Ação</th></tr></thead><tbody>
            ${candidates.map((r,i) => `<tr>
              <td><span class="rank">${i+1}</span></td>
              <td><span class="patient-name">${esc(r.patient.name)}</span><span class="secondary">${priorityBadge(effectivePriority(r))}</span></td>
              <td>${esc(r.specialty)}</td><td><span class="score">${scoreOf(r)}</span></td>
              <td><button class="btn btn-primary" data-create-plan="${r.id}">${r.status === 'called' ? 'Agendar' : 'Convocar e agendar'}</button></td>
            </tr>`).join('')}
          </tbody></table>` : emptyState('Sem candidatos', 'Não há solicitações aprovadas aguardando grade.')}
        </div>
      </article>

      <article class="card">
        <div class="card-header"><div><h3>Grades ativas</h3><p>Pacotes de sessões em andamento.</p></div></div>
        <div class="card-body">
          ${plans.length ? plans.map(p => {
            const request = appState.requests.find(r => r.id === p.requestId);
            const done = p.sessions.filter(s => s.status === 'present').length;
            return `<div class="metric-row">
              <header><strong>${esc(request?.patient.name || 'Paciente')}</strong><span>${done}/${p.totalSessions} sessões</span></header>
              <div class="progress"><span style="width:${Math.round(done / p.totalSessions * 100)}%"></span></div>
              <small>${esc(p.specialty)} · ${esc(p.professional)} · ${statusBadge(p.status === 'blocked' ? 'blocked' : 'treatment')}</small>
            </div>`;
          }).join('') : emptyState('Nenhuma grade ativa', 'Crie um pacote de sessões para visualizar a ocupação.')}
        </div>
      </article>
    </section>
  `;
}

function renderTreatments() {
  setTitle(currentRole === 'profissional' ? 'Meus atendimentos' : 'Atendimentos');
  const plans = [...appState.plans].sort((a,b) => new Date(b.createdAt) - new Date(a.createdAt));
  $('#page-content').innerHTML = `
    ${plans.length ? plans.map(plan => treatmentCard(plan)).join('') : `<article class="card">${emptyState('Nenhum plano terapêutico', 'As grades criadas pela recepção aparecerão aqui.')}</article>`}
  `;
}

function treatmentCard(plan) {
  const request = appState.requests.find(r => r.id === plan.requestId);
  const completed = plan.sessions.filter(s => s.status === 'present').length;
  const absent = plan.sessions.filter(s => s.status === 'absent').length;
  const next = plan.sessions.find(s => s.status === 'planned');
  return `<article class="card" style="margin-bottom:18px">
    <div class="card-header">
      <div><h3>${esc(request?.patient.name || 'Paciente')}</h3><p>${esc(plan.specialty)} · ${esc(plan.professional)} · ${esc(request?.protocol || '')}</p></div>
      ${plan.status === 'blocked' ? '<span class="badge badge-danger">Grade bloqueada</span>' : plan.status === 'completed' ? '<span class="badge badge-neutral">Plano concluído</span>' : '<span class="badge badge-success">Plano ativo</span>'}
    </div>
    <div class="card-body">
      <div class="grid-3">
        <div class="detail"><span>Pacote</span><strong>${plan.totalSessions} sessões · ${plan.frequency}x/semana</strong></div>
        <div class="detail"><span>Próxima sessão</span><strong>${next ? `${formatDate(next.date)} às ${esc(plan.time)}` : 'Sem sessão pendente'}</strong></div>
        <div class="detail"><span>Faltas consecutivas</span><strong>${plan.consecutiveAbsences || 0} de ${appState.settings.maxConsecutiveAbsences}</strong></div>
      </div>
      <div class="session-strip" style="margin:18px 0">
        ${plan.sessions.map(s => `<span class="session-dot ${s.status === 'present' ? 'done' : s.status === 'absent' ? 'absent' : 'planned'}" title="Sessão ${s.number}: ${s.status}">${s.number}</span>`).join('')}
      </div>
      <div class="action-row">
        ${plan.status === 'active' && next ? `
          <button class="btn btn-primary" data-session-status="present" data-plan="${plan.id}" data-session="${next.number}">Registrar presença</button>
          <button class="btn btn-danger" data-session-status="absent" data-plan="${plan.id}" data-session="${next.number}">Registrar falta</button>
          <button class="btn btn-warning" data-session-status="justified" data-plan="${plan.id}" data-session="${next.number}">Falta justificada</button>
        ` : ''}
        ${plan.status === 'blocked' ? `<button class="btn btn-primary" data-unblock-plan="${plan.id}">Reativar após análise</button>` : ''}
        ${plan.status !== 'completed' ? `<button class="btn btn-secondary" data-finish-plan="${plan.id}">Finalizar plano</button>` : `<span class="badge badge-neutral">Desfecho: ${esc(plan.outcome || 'Concluído')}</span>`}
      </div>
      <p class="secondary" style="margin-top:12px">Realizadas: ${completed} · Faltas: ${absent}</p>
    </div>
  </article>`;
}

function renderReports() {
  setTitle('Relatórios');
  const all = appState.requests;
  const queues = all.filter(r => ['approved','queue','called'].includes(r.status));
  const avgWait = queues.length ? Math.round(queues.reduce((sum,r) => sum + waitingPoints(r), 0) / queues.length) : 0;
  const bySpecialty = SPECIALTIES.map(s => ({ name: s, count: all.filter(r => r.specialty === s).length }));
  const maxCount = Math.max(1, ...bySpecialty.map(x => x.count));
  const totalSessions = appState.plans.flatMap(p => p.sessions);
  const present = totalSessions.filter(s => s.status === 'present').length;
  const absences = totalSessions.filter(s => s.status === 'absent').length;

  $('#page-content').innerHTML = `
    <section class="stats-grid">
      ${statCard('⏱', avgWait, 'Espera média na fila', 'dias')}
      ${statCard('⚠', all.filter(r => effectivePriority(r) === 'P1' && !['completed','rejected'].includes(r.status)).length, 'Casos P1 ativos', 'prioridade alta')}
      ${statCard('📎', all.filter(r => r.status === 'complement').length, 'Complementações', 'documentação')}
      ${statCard('✓', present, 'Sessões realizadas', `${absences} faltas`)}
    </section>
    <section class="grid-2">
      <article class="card">
        <div class="card-header"><div><h3>Demanda por serviço</h3><p>Total de solicitações cadastradas.</p></div></div>
        <div class="card-body">
          ${bySpecialty.map(item => `<div class="metric-row"><header><strong>${item.name}</strong><span>${item.count}</span></header><div class="progress"><span style="width:${Math.round(item.count/maxCount*100)}%"></span></div></div>`).join('')}
        </div>
      </article>
      <article class="card">
        <div class="card-header"><div><h3>Indicadores de fluxo</h3><p>Visão resumida da operação demonstrativa.</p></div></div>
        <div class="card-body kpi-list">
          <div class="kpi-item"><span>Solicitações recebidas</span><strong>${all.length}</strong></div>
          <div class="kpi-item"><span>Em análise regulatória</span><strong>${all.filter(r => ['sent','analysis'].includes(r.status)).length}</strong></div>
          <div class="kpi-item"><span>Aprovadas / fila</span><strong>${queues.length}</strong></div>
          <div class="kpi-item"><span>Em tratamento</span><strong>${all.filter(r => ['scheduled','treatment','blocked'].includes(r.status)).length}</strong></div>
          <div class="kpi-item"><span>Negadas</span><strong>${all.filter(r => r.status === 'rejected').length}</strong></div>
          <div class="kpi-item"><span>Taxa de presença</span><strong>${present + absences ? Math.round(present/(present+absences)*100) : 0}%</strong></div>
        </div>
      </article>
    </section>
  `;
}

function renderAudit() {
  setTitle('Auditoria');
  $('#page-content').innerHTML = `
    <article class="card">
      <div class="card-header"><div><h3>Registro de atividades</h3><p>As alterações importantes ficam registradas com ator, data e detalhe.</p></div><span class="badge badge-info">${appState.logs.length} eventos</span></div>
      <div class="card-body timeline">
        ${appState.logs.length ? appState.logs.map(log => `<div class="timeline-item">
          <span class="timeline-dot"></span>
          <div><strong>${esc(log.action)}</strong><p>${formatDateTime(log.createdAt)} · ${esc(log.actor)}<br>${esc(log.details)}</p></div>
        </div>`).join('') : emptyState('Sem eventos', 'As ações realizadas aparecerão aqui.')}
      </div>
    </article>
  `;
}

function renderDataManagement() {
  setTitle('Dados da demonstração');
  $('#page-content').innerHTML = `
    <section class="grid-2">
      <article class="card">
        <div class="card-header"><div><h3>Banco local</h3><p>IndexedDB do navegador atual.</p></div></div>
        <div class="card-body kpi-list">
          <div class="kpi-item"><span>Versão</span><strong>${esc(appState.version || APP_VERSION)}</strong></div>
          <div class="kpi-item"><span>Solicitações</span><strong>${appState.requests.length}</strong></div>
          <div class="kpi-item"><span>Planos terapêuticos</span><strong>${appState.plans.length}</strong></div>
          <div class="kpi-item"><span>Registros de auditoria</span><strong>${appState.logs.length}</strong></div>
          <div class="kpi-item"><span>Pontos por dia</span><strong>+${appState.settings.dailyWaitingPoints}</strong></div>
        </div>
      </article>
      <article class="card">
        <div class="card-header"><div><h3>Ferramentas</h3><p>Exporte, importe ou restaure os dados fictícios.</p></div></div>
        <div class="card-body">
          <div class="alert alert-warning">Esta versão é somente demonstrativa. Não possui autenticação real, criptografia própria, backup em servidor ou regras de acesso do Firebase.</div>
          <div class="action-row" style="margin-top:16px">
            <button class="btn btn-primary" data-export>Exportar JSON</button>
            <label class="btn btn-secondary" for="import-json" style="display:inline-block">Importar JSON</label>
            <input id="import-json" type="file" accept="application/json" class="hidden">
            <button class="btn btn-danger" data-reset-demo>Restaurar demonstração</button>
          </div>
        </div>
      </article>
    </section>
  `;
}

async function handlePageSubmit(event) {
  if (event.target.id !== 'request-form') return;
  event.preventDefault();
  const form = event.target;
  const data = new FormData(form);
  const files = [...($('#documents')?.files || [])];
  if (!files.length) return showToast('Anexe ao menos um documento.');
  if (files.length > 3) return showToast('Use no máximo 3 arquivos nesta demonstração.');
  if (files.some(f => f.size > 1024 * 1024)) return showToast('Cada arquivo deve ter no máximo 1 MB.');

  const emergency = data.get('emergency') === 'yes';
  const docs = [];
  for (const file of files) {
    docs.push({ name: file.name, type: file.type, size: file.size, data: await readFileAsDataUrl(file) });
  }

  const request = {
    id: uid('req'),
    protocol: makeProtocol(),
    createdAt: isoDateTime(),
    queueSince: null,
    patient: {
      name: data.get('patientName').trim(), cpf: data.get('cpf').trim(), cns: data.get('cns').trim(),
      dob: data.get('dob'), phone: data.get('phone').trim()
    },
    ubs: data.get('ubs'), doctor: 'Médico demonstrador', specialty: data.get('specialty'), cid: data.get('cid').trim(),
    clinicalHistory: data.get('clinicalHistory').trim(), previousTreatment: data.get('previousTreatment').trim(),
    urgency: data.get('urgency'), window: data.get('window'), legalFlags: data.getAll('legalFlags'), emergency,
    documents: docs, status: emergency ? 'sent' : 'sent', regulatorPriority: null, regulatorNote: '',
    lastUpdate: isoDateTime(), createdBy: 'Médico demonstrador'
  };

  appState.requests.unshift(request);
  appState.sequence += 1;
  logAction('Solicitação enviada', `${request.protocol} criado para ${request.patient.name} em ${request.specialty}.`, request.id);
  await saveState();
  showToast('Solicitação enviada para a regulação.');
  navigate('my-requests');
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function handlePageInput(event) {
  if (event.target.closest('#request-form')) updateScorePreview();
  if (['reg-filter-specialty','reg-filter-status','reg-search'].includes(event.target.id)) filterRegulation();
  if (['queue-filter-specialty','queue-filter-priority','queue-search'].includes(event.target.id)) filterQueue();
  if (event.target.id === 'import-json') importJsonFile(event.target.files?.[0]);
}

function filterRegulation() {
  const specialty = $('#reg-filter-specialty')?.value || '';
  const status = $('#reg-filter-status')?.value || '';
  const search = ($('#reg-search')?.value || '').toLowerCase();
  const filtered = appState.requests.filter(r =>
    (!specialty || r.specialty === specialty) &&
    (!status || r.status === status) &&
    (!search || `${r.patient.name} ${r.patient.cpf} ${r.protocol}`.toLowerCase().includes(search))
  );
  $('#regulation-table').innerHTML = regulationTable(filtered);
}

function filterQueue() {
  const specialty = $('#queue-filter-specialty')?.value || '';
  const priority = $('#queue-filter-priority')?.value || '';
  const search = ($('#queue-search')?.value || '').toLowerCase();
  const filtered = appState.requests.filter(r => ['approved','queue','called','scheduled','treatment','blocked'].includes(r.status))
    .filter(r => (!specialty || r.specialty === specialty) && (!priority || effectivePriority(r) === priority) && (!search || `${r.patient.name} ${r.protocol}`.toLowerCase().includes(search)));
  $('#queue-table').innerHTML = queueTable(filtered);
}

async function handlePageClick(event) {
  const go = event.target.closest('[data-go]');
  if (go) return navigate(go.dataset.go);

  const view = event.target.closest('[data-view-request]');
  if (view) return showRequestDetails(view.dataset.viewRequest);

  const regulate = event.target.closest('[data-regulate]');
  if (regulate) return showRegulationModal(regulate.dataset.regulate);

  const complement = event.target.closest('[data-complement-request]');
  if (complement) return showComplementModal(complement.dataset.complementRequest);

  const createPlan = event.target.closest('[data-create-plan]');
  if (createPlan) return showPlanModal(createPlan.dataset.createPlan);

  const sessionButton = event.target.closest('[data-session-status]');
  if (sessionButton) return updateSession(sessionButton.dataset.plan, Number(sessionButton.dataset.session), sessionButton.dataset.sessionStatus);

  const unblock = event.target.closest('[data-unblock-plan]');
  if (unblock) return unblockPlan(unblock.dataset.unblockPlan);

  const finish = event.target.closest('[data-finish-plan]');
  if (finish) return showFinishPlanModal(finish.dataset.finishPlan);

  if (event.target.closest('[data-export]')) return exportJson();
  if (event.target.closest('[data-reset-demo]')) return resetDemo();
}

function showRequestDetails(id) {
  const request = appState.requests.find(r => r.id === id);
  if (!request) return;
  const plan = request.planId ? appState.plans.find(p => p.id === request.planId) : null;
  showModal(`Solicitação ${request.protocol}`, `
    <div class="details-grid">
      ${detail('Paciente', request.patient.name)}
      ${detail('CPF / CNS', `${request.patient.cpf} · ${request.patient.cns || 'sem CNS'}`)}
      ${detail('Nascimento / idade', `${formatDate(request.patient.dob)} · ${ageFromDob(request.patient.dob)} anos`)}
      ${detail('Contato', request.patient.phone)}
      ${detail('Serviço', request.specialty)}
      ${detail('UBS / solicitante', `${request.ubs} · ${request.doctor}`)}
      ${detail('CID', request.cid)}
      ${detail('Status', STATUS[request.status]?.[0] || request.status)}
    </div>
    <div class="form-section" style="margin-top:18px"><h3>História clínica</h3><p>${esc(request.clinicalHistory)}</p></div>
    ${request.regulatorNote ? `<div class="alert alert-info"><strong>Observação regulatória:</strong><br>${esc(request.regulatorNote)}</div>` : ''}
    <div class="form-section" style="margin-top:18px"><h3>Memória de cálculo</h3>${scoreMemory(request)}</div>
    <div class="form-section"><h3>Documentos</h3>${documentsHtml(request.documents)}</div>
    ${plan ? `<div class="alert alert-success"><strong>Plano terapêutico:</strong> ${plan.totalSessions} sessões, ${plan.frequency}x por semana, com ${esc(plan.professional)}.</div>` : ''}
  `, { requestId: request.id });
}

function detail(label, value) {
  return `<div class="detail"><span>${esc(label)}</span><strong>${esc(value)}</strong></div>`;
}

function scoreMemory(request) {
  return `<div class="memory-box">
    <div class="memory-line"><span>Urgência clínica</span><strong>${urgencyPoints(request.urgency)}</strong></div>
    <div class="memory-line"><span>Janela terapêutica</span><strong>${windowPoints(request.window)}</strong></div>
    <div class="memory-line"><span>Prioridade legal</span><strong>${legalPoints(request.legalFlags, request.patient.dob)}</strong></div>
    <div class="memory-line"><span>Tempo de espera</span><strong>${waitingPoints(request)}</strong></div>
    <div class="memory-line total"><span>Total atual</span><strong>${scoreOf(request)} pontos</strong></div>
  </div>`;
}

function documentsHtml(documents = []) {
  if (!documents.length) return '<div class="alert alert-warning">Nenhum documento anexado.</div>';
  return documents.map((doc, index) => `<div class="kpi-item"><span>📎 ${esc(doc.name)}<small class="secondary">${Math.round((doc.size || 0)/1024)} KB</small></span>${doc.data ? `<button class="btn btn-secondary" type="button" data-open-document="${index}">Abrir</button>` : '<strong>Metadado demonstrativo</strong>'}</div>`).join('');
}

function showComplementModal(id) {
  const request = appState.requests.find(r => r.id === id);
  if (!request) return;
  showModal(`Complementar ${request.protocol}`, `
    <div class="alert alert-warning"><strong>Solicitação do regulador:</strong><br>${esc(request.regulatorNote || 'Complementar informações clínicas ou documentos.')}</div>
    <div class="form-grid" style="margin-top:16px">
      <div class="field full"><label for="complement-note">Resposta do médico *</label><textarea id="complement-note" placeholder="Descreva as informações adicionais solicitadas."></textarea></div>
      <div class="field full"><label for="complement-documents">Novos documentos</label><input id="complement-documents" type="file" accept=".pdf,.jpg,.jpeg,.png" multiple><small>Até 3 arquivos de 1 MB cada.</small></div>
    </div>
    <div class="action-row right" style="margin-top:16px"><button class="btn btn-primary" type="button" data-save-complement="${request.id}">Reenviar para análise</button></div>
  `, { requestId: request.id });
}

function showRegulationModal(id) {
  const request = appState.requests.find(r => r.id === id);
  if (!request) return;
  showModal(`Análise de ${request.patient.name}`, `
    <div class="alert ${request.emergency ? 'alert-danger' : 'alert-info'}">${request.emergency ? '<strong>Indicador de emergência declarado.</strong> O regulador deve orientar o fluxo de urgência e não manter o caso na fila comum.' : 'A pontuação abaixo é uma sugestão algorítmica. A decisão clínica permanece com o regulador.'}</div>
    <div class="details-grid" style="margin-top:16px">
      ${detail('Protocolo', request.protocol)}${detail('Serviço', request.specialty)}${detail('CID', request.cid)}${detail('UBS', request.ubs)}
    </div>
    <div class="form-section" style="margin-top:18px"><h3>História clínica</h3><p>${esc(request.clinicalHistory)}</p></div>
    <div class="form-section"><h3>Memória de cálculo</h3>${scoreMemory(request)}</div>
    <div class="form-section"><h3>Documentos anexados</h3>${documentsHtml(request.documents)}</div>
    <div class="form-grid">
      <div class="field"><label for="reg-priority">Classificação confirmada</label><select id="reg-priority"><option value="P0" ${effectivePriority(request)==='P0'?'selected':''}>P0 — Emergência</option><option value="P1" ${effectivePriority(request)==='P1'?'selected':''}>P1 — Urgência</option><option value="P2" ${effectivePriority(request)==='P2'?'selected':''}>P2 — Prioritário</option><option value="P3" ${effectivePriority(request)==='P3'?'selected':''}>P3 — Eletivo</option></select></div>
      <div class="field"><label for="reg-status">Decisão</label><select id="reg-status"><option value="approved">Aprovar e inserir na fila</option><option value="complement">Solicitar complementação</option><option value="rejected">Negar justificadamente</option><option value="analysis">Manter em análise</option></select></div>
      <div class="field full"><label for="reg-note">Justificativa / orientação *</label><textarea id="reg-note" placeholder="Registre os fundamentos da decisão.">${esc(request.regulatorNote || '')}</textarea></div>
    </div>
    <div class="action-row right" style="margin-top:16px"><button class="btn btn-primary" type="button" data-save-regulation="${request.id}">Salvar decisão</button></div>
  `, { requestId: request.id });
}

function showPlanModal(requestId) {
  const request = appState.requests.find(r => r.id === requestId);
  if (!request) return;
  const professionals = {
    Fisioterapia: ['Fisioterapeuta Carlos Silva', 'Fisioterapeuta Juliana Prado'],
    Nutrição: ['Nutricionista Beatriz Ramos'],
    Psicologia: ['Psicóloga Mariana Lopes', 'Psicólogo Rafael Dias']
  }[request.specialty];
  showModal(`Criar grade para ${request.patient.name}`, `
    <div class="alert alert-info">Paciente sugerido com ${scoreOf(request)} pontos e prioridade ${effectivePriority(request)}. A grade será criada como um pacote de sessões.</div>
    <div class="form-grid" style="margin-top:16px">
      <div class="field"><label for="plan-professional">Profissional *</label><select id="plan-professional">${professionals.map(p => `<option>${esc(p)}</option>`).join('')}</select></div>
      <div class="field"><label for="plan-total">Quantidade de sessões *</label><input id="plan-total" type="number" min="1" max="30" value="10"></div>
      <div class="field"><label for="plan-frequency">Frequência semanal *</label><select id="plan-frequency"><option value="1">1 vez por semana</option><option value="2" selected>2 vezes por semana</option><option value="3">3 vezes por semana</option></select></div>
      <div class="field"><label for="plan-time">Horário *</label><input id="plan-time" type="time" value="14:00"></div>
      <div class="field"><label for="plan-start">Data inicial *</label><input id="plan-start" type="date" value="${isoDate(new Date(Date.now()+86400000))}"></div>
      <div class="field"><label for="plan-weekdays">Dias da semana *</label><input id="plan-weekdays" value="Segunda e quarta-feira"></div>
    </div>
    <div class="action-row right" style="margin-top:16px"><button class="btn btn-primary" type="button" data-save-plan="${request.id}">Criar pacote e agendar</button></div>
  `);
}

function showFinishPlanModal(planId) {
  const plan = appState.plans.find(p => p.id === planId);
  const request = appState.requests.find(r => r.id === plan?.requestId);
  if (!plan || !request) return;
  showModal(`Finalizar plano de ${request.patient.name}`, `
    <div class="alert alert-warning">O profissional deve registrar obrigatoriamente um desfecho ao encerrar o pacote.</div>
    <div class="form-grid" style="margin-top:16px">
      <div class="field"><label for="finish-outcome">Desfecho *</label><select id="finish-outcome"><option value="Alta">Alta</option><option value="Renovação solicitada">Solicitar renovação</option><option value="Desligamento">Desligamento</option></select></div>
      <div class="field full"><label for="finish-note">Evolução e justificativa *</label><textarea id="finish-note" placeholder="Registre resultado, evolução, motivo da renovação ou desligamento."></textarea></div>
    </div>
    <div class="action-row right" style="margin-top:16px"><button class="btn btn-primary" type="button" data-save-finish="${plan.id}">Registrar desfecho</button></div>
  `);
}

function showModal(title, html, context = {}) {
  $('#modal-title').textContent = title;
  $('#modal-body').innerHTML = html;
  $('#modal').dataset.requestId = context.requestId || '';
  $('#modal').showModal();
}

async function handleModalClick(event) {
  const saveReg = event.target.closest('[data-save-regulation]');
  if (saveReg) return saveRegulation(saveReg.dataset.saveRegulation);
  const saveComplement = event.target.closest('[data-save-complement]');
  if (saveComplement) return saveComplementResponse(saveComplement.dataset.saveComplement);
  const savePlan = event.target.closest('[data-save-plan]');
  if (savePlan) return savePlan(savePlan.dataset.savePlan);
  const saveFinish = event.target.closest('[data-save-finish]');
  if (saveFinish) return saveFinishPlan(saveFinish.dataset.saveFinish);
  const openDocument = event.target.closest('[data-open-document]');
  if (openDocument) {
    const requestId = $('#modal').dataset.requestId;
    const request = appState.requests.find(r => r.id === requestId);
    const doc = request?.documents?.[Number(openDocument.dataset.openDocument)];
    if (doc?.data) window.open(doc.data, '_blank', 'noopener');
  }
}

async function saveComplementResponse(requestId) {
  const request = appState.requests.find(r => r.id === requestId);
  if (!request) return;
  const note = $('#complement-note').value.trim();
  const files = [...($('#complement-documents')?.files || [])];
  if (!note) return showToast('Informe a resposta ao regulador.');
  if (files.length > 3) return showToast('Use no máximo 3 novos arquivos.');
  if (files.some(file => file.size > 1024 * 1024)) return showToast('Cada arquivo deve ter no máximo 1 MB.');
  for (const file of files) {
    request.documents.push({ name: file.name, type: file.type, size: file.size, data: await readFileAsDataUrl(file) });
  }
  request.complementResponse = note;
  request.status = 'sent';
  request.lastUpdate = isoDateTime();
  logAction('Complementação enviada', `${request.protocol} reenviado ao regulador com informações adicionais.`, request.id);
  await saveState();
  $('#modal').close();
  showToast('Complementação enviada para nova análise.');
  renderPage();
}

async function saveRegulation(requestId) {
  const request = appState.requests.find(r => r.id === requestId);
  if (!request) return;
  const priority = $('#reg-priority').value;
  const decision = $('#reg-status').value;
  const note = $('#reg-note').value.trim();
  if (!note) return showToast('Registre a justificativa da decisão.');

  request.regulatorPriority = priority;
  request.regulatorNote = note;
  request.status = decision;
  request.lastUpdate = isoDateTime();
  if (decision === 'approved') {
    request.status = priority === 'P0' ? 'sent' : 'queue';
    request.queueSince = request.queueSince || isoDate();
  }
  if (decision === 'rejected') request.closedAt = isoDateTime();
  logAction('Decisão regulatória registrada', `${request.protocol}: ${STATUS[request.status]?.[0] || request.status}, classificação ${priority}.`, request.id);
  await saveState();
  $('#modal').close();
  showToast('Decisão regulatória salva.');
  renderPage();
}

async function savePlan(requestId) {
  const request = appState.requests.find(r => r.id === requestId);
  if (!request) return;
  const total = Number($('#plan-total').value);
  const frequency = Number($('#plan-frequency').value);
  const start = $('#plan-start').value;
  const time = $('#plan-time').value;
  const professional = $('#plan-professional').value;
  const weekdaysText = $('#plan-weekdays').value.trim();
  if (!total || !start || !time || !professional || !weekdaysText) return showToast('Preencha todos os dados da grade.');

  const intervalDays = Math.max(1, Math.round(7 / frequency));
  const base = new Date(`${start}T12:00:00`);
  const plan = {
    id: uid('plan'), requestId, specialty: request.specialty, professional, totalSessions: total, frequency,
    weekdays: [weekdaysText], time, startDate: start, status: 'active', consecutiveAbsences: 0, outcome: null, createdAt: isoDateTime(),
    sessions: Array.from({ length: total }, (_, i) => ({
      number: i + 1,
      date: isoDate(new Date(base.getTime() + i * intervalDays * 86400000)),
      status: 'planned', note: ''
    }))
  };
  appState.plans.unshift(plan);
  request.planId = plan.id;
  request.status = 'treatment';
  request.lastUpdate = isoDateTime();
  logAction('Pacote terapêutico criado', `${total} sessões de ${request.specialty} agendadas para ${request.patient.name} com ${professional}.`, request.id);
  await saveState();
  $('#modal').close();
  showToast('Grade terapêutica criada.');
  renderPage();
}

async function updateSession(planId, sessionNumber, status) {
  const plan = appState.plans.find(p => p.id === planId);
  const request = appState.requests.find(r => r.id === plan?.requestId);
  const session = plan?.sessions.find(s => s.number === sessionNumber);
  if (!plan || !request || !session) return;
  session.status = status;
  session.note = status === 'present' ? 'Sessão realizada.' : status === 'absent' ? 'Falta sem justificativa.' : 'Falta justificada.';

  if (status === 'absent') plan.consecutiveAbsences = (plan.consecutiveAbsences || 0) + 1;
  else plan.consecutiveAbsences = 0;

  if (plan.consecutiveAbsences >= appState.settings.maxConsecutiveAbsences) {
    plan.status = 'blocked';
    request.status = 'blocked';
    logAction('Grade bloqueada por faltas', `${request.patient.name} atingiu ${plan.consecutiveAbsences} faltas consecutivas sem justificativa.`, request.id);
    showToast('Duas faltas consecutivas: grade bloqueada provisoriamente.');
  } else {
    logAction('Sessão atualizada', `Sessão ${sessionNumber} de ${request.patient.name}: ${status}.`, request.id);
    showToast('Sessão registrada.');
  }
  await saveState();
  renderPage();
}

async function unblockPlan(planId) {
  const plan = appState.plans.find(p => p.id === planId);
  const request = appState.requests.find(r => r.id === plan?.requestId);
  if (!plan || !request) return;
  plan.status = 'active';
  plan.consecutiveAbsences = 0;
  request.status = 'treatment';
  logAction('Grade reativada', `Plano de ${request.patient.name} reativado após análise responsável.`, request.id);
  await saveState();
  showToast('Grade reativada.');
  renderPage();
}

async function saveFinishPlan(planId) {
  const plan = appState.plans.find(p => p.id === planId);
  const request = appState.requests.find(r => r.id === plan?.requestId);
  if (!plan || !request) return;
  const outcome = $('#finish-outcome').value;
  const note = $('#finish-note').value.trim();
  if (!note) return showToast('Informe a evolução e a justificativa.');

  plan.status = 'completed';
  plan.outcome = outcome;
  plan.outcomeNote = note;
  plan.finishedAt = isoDateTime();
  request.status = outcome === 'Renovação solicitada' ? 'approved' : 'completed';
  request.closedAt = outcome === 'Renovação solicitada' ? null : isoDateTime();
  if (outcome === 'Renovação solicitada') {
    request.queueSince = isoDate();
    request.planId = null;
  }
  logAction('Plano finalizado', `${request.patient.name}: ${outcome}. ${note}`, request.id);
  await saveState();
  $('#modal').close();
  showToast(`Desfecho registrado: ${outcome}.`);
  renderPage();
}

function exportJson() {
  const blob = new Blob([JSON.stringify(appState, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `regula-cran-demo-${isoDate()}.json`;
  anchor.click();
  URL.revokeObjectURL(url);
  showToast('Arquivo JSON exportado.');
}

async function importJsonFile(file) {
  if (!file) return;
  try {
    const parsed = JSON.parse(await file.text());
    if (!Array.isArray(parsed.requests) || !Array.isArray(parsed.plans) || !Array.isArray(parsed.logs)) throw new Error('Estrutura inválida');
    appState = parsed;
    appState.settings ||= { dailyWaitingPoints: 1, maxConsecutiveAbsences: 2 };
    await saveState();
    showToast('Dados importados com sucesso.');
    renderPage();
  } catch (error) {
    console.error(error);
    showToast('O arquivo selecionado não é um backup válido.');
  }
}

async function resetDemo() {
  const confirmed = confirm('Restaurar os dados fictícios originais? Todas as alterações locais serão apagadas.');
  if (!confirmed) return;
  await clearState();
  appState = seedState();
  await saveState();
  showToast('Demonstração restaurada.');
  renderPage();
}

document.addEventListener('DOMContentLoaded', initialize);
