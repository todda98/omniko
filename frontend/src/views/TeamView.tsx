import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Edit3,
  FolderGit2,
  FolderOpen,
  FolderPlus,
  Globe,
  Link2,
  Lock,
  MessageSquare,
  Plus,
  RefreshCw,
  Send,
  Server,
  Settings2,
  ShieldCheck,
  Trash2,
  Unplug,
  UserMinus,
  UserPlus,
  Users,
} from 'lucide-react';
import { useI18n } from '../lib/i18n';
import { setDisplayName } from '../lib/theme';
import { setSessionToken } from '../lib/token';

interface LocalUser {
  id: string;
  display_name: string;
  role: string;
  has_pin: boolean;
  avatar_color: string;
  created_at: string;
}

interface Team {
  id: string;
  name: string;
  description: string;
  owner_user_id: string;
  member_count: number;
  created_at: string;
}

interface TeamMember {
  team_id: string;
  user_id: string;
  role: string;
  display_name: string;
  avatar_color: string;
}

interface TeamMessage {
  id: string;
  team_id: string;
  sender_user_id: string;
  sender_name: string;
  content: string;
  agent_mention: string;
  is_agent_reply: boolean;
  created_at: string;
}

interface TeamProject {
  id: string;
  team_id: string;
  name: string;
  kind: string;
  app_slug: string;
  folder_path?: string;
  linked_project_id?: string;
  created_by: string;
  created_at: string;
}

interface HostProjectItem {
  id: string;
  name: string;
  root_path?: string;
  path?: string;
}

interface RemoteHubSession {
  hubUrl: string;
  teamId: string;
  teamName: string;
  userId: string;
  displayName: string;
  role: string;
  teamToken: string;
}

interface RemoteHubCache {
  members: TeamMember[];
  messages: TeamMessage[];
  projects: TeamProject[];
  syncedAt: string;
}

interface Props {
  getApi: (path: string) => string;
}

const ACTIVE_USER_KEY = 'omnilocal_active_user_id';
const REMOTE_HUB_KEY = 'omniko_remote_team_hub';
const AVATAR_COLORS = ['#10b981', '#0ea5e9', '#6366f1', '#f59e0b', '#ec4899'];

function loadRemoteHub(): RemoteHubSession | null {
  try {
    const raw = localStorage.getItem(REMOTE_HUB_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed?.hubUrl && parsed?.teamId && parsed?.teamToken) return parsed as RemoteHubSession;
  } catch {
    /* ignore */
  }
  return null;
}

function saveRemoteHub(session: RemoteHubSession | null): void {
  try {
    if (session) localStorage.setItem(REMOTE_HUB_KEY, JSON.stringify(session));
    else localStorage.removeItem(REMOTE_HUB_KEY);
  } catch {
    /* ignore */
  }
}

function loadHubCache(teamId: string): RemoteHubCache | null {
  try {
    const raw = localStorage.getItem(`omniko_remote_team_cache_${teamId}`);
    return raw ? (JSON.parse(raw) as RemoteHubCache) : null;
  } catch {
    return null;
  }
}

function saveHubCache(teamId: string, cache: RemoteHubCache): void {
  try {
    localStorage.setItem(`omniko_remote_team_cache_${teamId}`, JSON.stringify(cache));
  } catch {
    /* ignore */
  }
}

function normalizeHubUrl(raw: string): string {
  const trimmed = (raw || '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (!/^https?:\/\//i.test(trimmed)) return '';
  return trimmed;
}

export function TeamView({ getApi }: Props) {
  const { L } = useI18n();
  const [mode, setMode] = useState<'local' | 'remote'>(() => (loadRemoteHub() ? 'remote' : 'local'));
  const [subTab, setSubTab] = useState<'chat' | 'projects' | 'manage'>('chat');

  // Local mode state
  const [users, setUsers] = useState<LocalUser[]>([]);
  const [activeUserId, setActiveUserId] = useState<string>(() => {
    try {
      return localStorage.getItem(ACTIVE_USER_KEY) || 'default';
    } catch {
      return 'default';
    }
  });
  const [teams, setTeams] = useState<Team[]>([]);
  const [activeTeamId, setActiveTeamId] = useState<string>('');
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [messages, setMessages] = useState<TeamMessage[]>([]);
  const [projects, setProjects] = useState<TeamProject[]>([]);
  const [hostProjects, setHostProjects] = useState<HostProjectItem[]>([]);
  const [notice, setNotice] = useState<string>('');
  const [error, setError] = useState<string>('');

  // Team management forms (isolated in Manage tab)
  const [newUserName, setNewUserName] = useState('');
  const [newUserPin, setNewUserPin] = useState('');
  const [newTeamName, setNewTeamName] = useState('');
  const [newTeamDesc, setNewTeamDesc] = useState('');
  const [editingTeamId, setEditingTeamId] = useState<string | null>(null);
  const [editTeamName, setEditTeamName] = useState('');
  const [editTeamDesc, setEditTeamDesc] = useState('');
  const [confirmDeleteTeamId, setConfirmDeleteTeamId] = useState<string | null>(null);
  const [newMemberId, setNewMemberId] = useState('');
  const [newMemberRole, setNewMemberRole] = useState<'editor' | 'viewer'>('editor');

  // Chat & project forms
  const [chatInput, setChatInput] = useState('');
  const [newProjectName, setNewProjectName] = useState('');
  const [newProjectPath, setNewProjectPath] = useState('');
  const [selectedHostProjectId, setSelectedHostProjectId] = useState('');
  const [createDiskFolder, setCreateDiskFolder] = useState(true);
  const [pinModalUser, setPinModalUser] = useState<LocalUser | null>(null);
  const [pinAttempt, setPinAttempt] = useState('');

  // Local Invite Generator
  const [generatedInvite, setGeneratedInvite] = useState<{ teamId: string; code: string; expiresAt: string; role: string } | null>(null);
  const [inviteCopied, setInviteCopied] = useState(false);

  // Remote Team Hub (Model B1) state
  const [remoteHub, setRemoteHub] = useState<RemoteHubSession | null>(() => loadRemoteHub());
  const [remoteOfflineCache, setRemoteOfflineCache] = useState<string>('');
  const [joinHubUrl, setJoinHubUrl] = useState('');
  const [joinInviteCode, setJoinInviteCode] = useState('');
  const [joinDisplayName, setJoinDisplayName] = useState('');
  const [joiningHub, setJoiningHub] = useState(false);

  const flash = (msg: string, isErr = false) => {
    if (isErr) {
      setError(msg);
      setNotice('');
    } else {
      setNotice(msg);
      setError('');
    }
  };

  const loadUsersAndTeams = useCallback(async () => {
    try {
      const [uRes, tRes, hpRes] = await Promise.all([
        fetch(getApi('/api/users')),
        fetch(getApi('/api/teams')),
        fetch(getApi('/api/projects')).catch(() => null),
      ]);
      if (uRes.ok) {
        const uData = await uRes.json();
        setUsers(uData.users || []);
      }
      if (tRes.ok) {
        const tData = await tRes.json();
        const list: Team[] = tData.teams || [];
        setTeams(list);
        setActiveTeamId(prev => (prev && list.some(t => t.id === prev) ? prev : list[0]?.id || ''));
      }
      if (hpRes && hpRes.ok) {
        const hpData = await hpRes.json();
        const arr = Array.isArray(hpData) ? hpData : hpData.projects || [];
        setHostProjects(arr);
      }
    } catch {
      flash(L('Backend Team non raggiungibile.', 'Team backend unavailable.'), true);
    }
  }, [getApi, L]);

  const loadLocalTeamDetails = useCallback(
    async (teamId: string) => {
      if (!teamId) {
        setMembers([]);
        setMessages([]);
        setProjects([]);
        return;
      }
      try {
        const [mRes, msgRes, pRes] = await Promise.all([
          fetch(getApi(`/api/teams/${teamId}/members`)),
          fetch(getApi(`/api/teams/${teamId}/messages`)),
          fetch(getApi(`/api/teams/${teamId}/projects`)),
        ]);
        if (mRes.ok) setMembers((await mRes.json()).members || []);
        if (msgRes.ok) setMessages((await msgRes.json()).messages || []);
        if (pRes.ok) setProjects((await pRes.json()).projects || []);
      } catch {
        flash(L('Errore nel caricamento del team.', 'Failed to load team details.'), true);
      }
    },
    [getApi, L],
  );

  const loadRemoteHubDetails = useCallback(async (hub: RemoteHubSession | null) => {
    if (!hub) {
      setMembers([]);
      setMessages([]);
      setProjects([]);
      setRemoteOfflineCache('');
      return;
    }
    const headers: HeadersInit = { 'X-Omniko-Team-Token': hub.teamToken };
    try {
      const [mRes, msgRes, pRes] = await Promise.all([
        fetch(`${hub.hubUrl}/api/teams/${hub.teamId}/members`, { headers }),
        fetch(`${hub.hubUrl}/api/teams/${hub.teamId}/messages`, { headers }),
        fetch(`${hub.hubUrl}/api/teams/${hub.teamId}/projects`, { headers }),
      ]);
      if (mRes.status === 401 || mRes.status === 403) {
        flash(L('Token Team Hub scaduto o revocato. Richiedi un nuovo invito.', 'Team Hub token expired or revoked. Request a new invite.'), true);
        return;
      }
      const nextMembers = mRes.ok ? (await mRes.json()).members || [] : [];
      const nextMessages = msgRes.ok ? (await msgRes.json()).messages || [] : [];
      const nextProjects = pRes.ok ? (await pRes.json()).projects || [] : [];
      setMembers(nextMembers);
      setMessages(nextMessages);
      setProjects(nextProjects);
      setRemoteOfflineCache('');
      saveHubCache(hub.teamId, {
        members: nextMembers,
        messages: nextMessages,
        projects: nextProjects,
        syncedAt: new Date().toISOString(),
      });
    } catch {
      const cached = loadHubCache(hub.teamId);
      if (cached) {
        setMembers(cached.members || []);
        setMessages(cached.messages || []);
        setProjects(cached.projects || []);
        setRemoteOfflineCache(cached.syncedAt);
      } else {
        flash(L('Team Hub offline e nessuna copia locale in cache.', 'Team Hub offline and no local cache available yet.'), true);
      }
    }
  }, [L]);

  useEffect(() => {
    if (mode === 'local') {
      void loadUsersAndTeams();
    } else {
      void loadRemoteHubDetails(remoteHub);
    }
  }, [mode, loadUsersAndTeams, loadRemoteHubDetails, remoteHub]);

  useEffect(() => {
    if (mode === 'local') {
      void loadLocalTeamDetails(activeTeamId);
    }
  }, [mode, activeTeamId, loadLocalTeamDetails]);

  const activateUser = (user: LocalUser, sessionToken?: string) => {
    setActiveUserId(user.id);
    if (sessionToken) setSessionToken(sessionToken);
    try {
      localStorage.setItem(ACTIVE_USER_KEY, user.id);
    } catch {
      /* ignore */
    }
    setDisplayName(user.display_name);
    flash(L(`Account attivo: ${user.display_name}`, `Active account: ${user.display_name}`));
  };

  const handleSelectUser = async (user: LocalUser) => {
    if (user.has_pin && user.id !== activeUserId) {
      setPinModalUser(user);
      setPinAttempt('');
      return;
    }
    try {
      const r = await fetch(getApi('/api/auth/login'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: user.id, password: '' }),
      });
      if (r.ok) {
        const d = await r.json();
        activateUser(d.user || user, d.session_token);
        return;
      }
    } catch {
      /* fallback */
    }
    activateUser(user);
  };

  const handleVerifyPin = async () => {
    if (!pinModalUser) return;
    try {
      const r = await fetch(getApi('/api/auth/login'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: pinModalUser.id, password: pinAttempt }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        flash(d.error || L('Password / PIN errato.', 'Incorrect password / PIN.'), true);
        return;
      }
      const user = d.user || pinModalUser;
      setPinModalUser(null);
      setPinAttempt('');
      activateUser(user, d.session_token);
    } catch {
      flash(L('Errore verifica PIN.', 'PIN verification error.'), true);
    }
  };

  const handleCreateUser = async () => {
    if (!newUserName.trim()) return;
    const color = AVATAR_COLORS[users.length % AVATAR_COLORS.length];
    const r = await fetch(getApi('/api/auth/register'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        display_name: newUserName.trim(),
        password: newUserPin.trim(),
        avatar_color: color,
      }),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) {
      flash(d.detail || L('Impossibile creare il profilo (password min. 4 caratteri).', 'Could not create profile (min. 4-char password).'), true);
      return;
    }
    setNewUserName('');
    setNewUserPin('');
    await loadUsersAndTeams();
    flash(L('Account locale creato.', 'Local account created.'));
  };

  const handleDeleteUser = async (userId: string) => {
    const r = await fetch(getApi(`/api/users/${userId}`), { method: 'DELETE' });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) {
      flash(d.detail || L('Impossibile eliminare questo profilo.', 'Could not delete profile.'), true);
      return;
    }
    await loadUsersAndTeams();
    flash(L('Profilo eliminato.', 'Profile deleted.'));
  };

  const handleCreateTeam = async () => {
    if (!newTeamName.trim()) return;
    const r = await fetch(getApi('/api/teams'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: newTeamName.trim(),
        description: newTeamDesc.trim(),
        owner_user_id: activeUserId,
      }),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) {
      flash(data.detail || L('Impossibile creare il team.', 'Could not create team.'), true);
      return;
    }
    setNewTeamName('');
    setNewTeamDesc('');
    await loadUsersAndTeams();
    if (data?.team?.id) setActiveTeamId(data.team.id);
    flash(L('Team creato con successo.', 'Team created successfully.'));
  };

  const handleSaveRenameTeam = async (teamId: string) => {
    if (!editTeamName.trim()) return;
    const r = await fetch(getApi(`/api/teams/${teamId}`), {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: editTeamName.trim(), description: editTeamDesc.trim() }),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) {
      flash(d.detail || L('Impossibile aggiornare il team.', 'Could not update team.'), true);
      return;
    }
    setEditingTeamId(null);
    await loadUsersAndTeams();
    flash(L('Team aggiornato.', 'Team updated.'));
  };

  const handleDeleteTeam = async (teamId: string) => {
    const r = await fetch(getApi(`/api/teams/${teamId}`), { method: 'DELETE' });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) {
      flash(d.detail || L('Solo il proprietario può eliminare il team.', 'Only the team owner can delete this team.'), true);
      return;
    }
    setConfirmDeleteTeamId(null);
    if (generatedInvite?.teamId === teamId) setGeneratedInvite(null);
    await loadUsersAndTeams();
    flash(L('Team eliminato (le cartelle su disco non sono state toccate).', 'Team deleted (disk folders were kept untouched).'));
  };

  const handleGenerateInvite = async (teamId: string) => {
    try {
      const r = await fetch(getApi(`/api/teams/${teamId}/invite`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ created_by: activeUserId, role: 'editor', expires_hours: 168 }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        flash(d.detail || L('Impossibile generare il codice invito.', 'Could not generate invite code.'), true);
        return;
      }
      setGeneratedInvite({ teamId, code: d.invite_code, expiresAt: d.expires_at, role: d.role });
      setInviteCopied(false);
    } catch {
      flash(L('Errore nella generazione invito.', 'Invite generation failed.'), true);
    }
  };

  const handleJoinRemoteHub = async () => {
    const cleanUrl = normalizeHubUrl(joinHubUrl);
    if (!cleanUrl) {
      flash(L('Inserisci un URL valido (es. https://pc-collega.ts.net:8000 o http://192.168.1.20:8000).', 'Enter a valid http:// or https:// Hub URL.'), true);
      return;
    }
    if (!joinInviteCode.trim() || !joinDisplayName.trim()) {
      flash(L('Inserisci codice invito e il tuo nome.', 'Enter invite code and your display name.'), true);
      return;
    }
    setJoiningHub(true);
    setError('');
    try {
      const r = await fetch(`${cleanUrl}/api/teams/join`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Omniko-Remote-Hub': '1',
        },
        body: JSON.stringify({
          invite_code: joinInviteCode.trim(),
          display_name: joinDisplayName.trim(),
          avatar_color: AVATAR_COLORS[1],
        }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        flash(d.error || d.detail || L('Codice invito non valido o Hub irraggiungibile.', 'Invalid invite code or Hub unreachable.'), true);
        return;
      }
      const nextSession: RemoteHubSession = {
        hubUrl: cleanUrl,
        teamId: d.team.id,
        teamName: d.team.name,
        userId: d.user.id,
        displayName: d.user.display_name,
        role: d.role || 'editor',
        teamToken: d.team_token,
      };
      saveRemoteHub(nextSession);
      setRemoteHub(nextSession);
      setJoinInviteCode('');
      setSubTab('chat');
      flash(L(`Connesso al Team Hub "${d.team.name}"! Il resto di Omniko resta 100% sul tuo server locale.`, `Connected to Team Hub "${d.team.name}"! Everything else stays 100% on your local PC.`));
    } catch {
      flash(L('Impossibile contattare il Team Hub (controlla LAN / Tailscale e URL).', 'Could not reach Team Hub (check LAN / Tailscale and URL).'), true);
    } finally {
      setJoiningHub(false);
    }
  };

  const handleDisconnectRemoteHub = () => {
    saveRemoteHub(null);
    setRemoteHub(null);
    setMembers([]);
    setMessages([]);
    setProjects([]);
    setRemoteOfflineCache('');
    flash(L('Disconnesso dal Team Hub remoto.', 'Disconnected from remote Team Hub.'));
  };

  const handleAddMember = async () => {
    if (!activeTeamId || !newMemberId) return;
    const r = await fetch(getApi(`/api/teams/${activeTeamId}/members`), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user_id: newMemberId, role: newMemberRole }),
    });
    if (!r.ok) {
      flash(L('Errore aggiunta membro.', 'Could not add member.'), true);
      return;
    }
    setNewMemberId('');
    await loadLocalTeamDetails(activeTeamId);
    await loadUsersAndTeams();
    flash(L('Membro aggiunto al team.', 'Member added to team.'));
  };

  const handleRemoveMember = async (targetUserId: string) => {
    if (!activeTeamId) return;
    const r = await fetch(getApi(`/api/teams/${activeTeamId}/members/${targetUserId}`), { method: 'DELETE' });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) {
      flash(d.detail || L('Impossibile rimuovere questo membro.', 'Could not remove member.'), true);
      return;
    }
    await loadLocalTeamDetails(activeTeamId);
    await loadUsersAndTeams();
    flash(L('Membro rimosso dal team.', 'Member removed from team.'));
  };

  const handleSendMessage = async () => {
    const text = chatInput.trim();
    if (!text) return;
    if (mode === 'remote') {
      if (!remoteHub) return;
      try {
        const r = await fetch(`${remoteHub.hubUrl}/api/teams/${remoteHub.teamId}/messages`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Omniko-Team-Token': remoteHub.teamToken,
          },
          body: JSON.stringify({ sender_user_id: remoteHub.userId, content: text }),
        });
        const data = await r.json().catch(() => ({}));
        if (!r.ok) {
          flash(data?.error || data?.detail || L('Invio bloccato.', 'Message blocked.'), true);
          return;
        }
        setChatInput('');
        await loadRemoteHubDetails(remoteHub);
      } catch {
        flash(L('Team Hub offline: impossibile inviare ora.', 'Team Hub offline: cannot send right now.'), true);
      }
      return;
    }

    if (!activeTeamId) return;
    const r = await fetch(getApi(`/api/teams/${activeTeamId}/messages`), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sender_user_id: activeUserId, content: text }),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) {
      flash(data?.error || L('Invio bloccato.', 'Message blocked.'), true);
      return;
    }
    setChatInput('');
    await loadLocalTeamDetails(activeTeamId);
  };

  const handleAddProject = async () => {
    const linked = hostProjects.find(p => p.id === selectedHostProjectId);
    const finalName = newProjectName.trim() || linked?.name || '';
    if (!finalName) return;
    const finalPath = newProjectPath.trim() || linked?.root_path || linked?.path || '';

    if (mode === 'remote') {
      if (!remoteHub) return;
      try {
        const r = await fetch(`${remoteHub.hubUrl}/api/teams/${remoteHub.teamId}/projects`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Omniko-Team-Token': remoteHub.teamToken,
          },
          body: JSON.stringify({
            name: finalName,
            created_by: remoteHub.userId,
            kind: 'project',
            folder_path: finalPath,
            create_folder: false,
          }),
        });
        if (!r.ok) {
          flash(L('Impossibile aggiungere il progetto sul Team Hub.', 'Could not add project on Team Hub.'), true);
          return;
        }
        setNewProjectName('');
        setNewProjectPath('');
        await loadRemoteHubDetails(remoteHub);
        flash(L('Progetto condiviso aggiunto al Team Hub.', 'Shared project added to Team Hub.'));
      } catch {
        flash(L('Team Hub offline.', 'Team Hub offline.'), true);
      }
      return;
    }

    if (!activeTeamId) return;
    const r = await fetch(getApi(`/api/teams/${activeTeamId}/projects`), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: finalName,
        created_by: activeUserId,
        kind: 'project',
        folder_path: finalPath,
        linked_project_id: linked?.id || '',
        create_folder: !finalPath && createDiskFolder,
      }),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) {
      flash(d.detail || L('Impossibile aggiungere il progetto.', 'Could not add project.'), true);
      return;
    }
    setNewProjectName('');
    setNewProjectPath('');
    setSelectedHostProjectId('');
    await loadLocalTeamDetails(activeTeamId);
    flash(
      d?.project?.folder_path
        ? L(`Progetto collegato alla cartella: ${d.project.folder_path}`, `Project linked to folder: ${d.project.folder_path}`)
        : L('Progetto aggiunto al team.', 'Project added to team.'),
    );
  };

  const handleDeleteProject = async (projectId: string) => {
    if (mode === 'remote') {
      if (!remoteHub) return;
      const r = await fetch(`${remoteHub.hubUrl}/api/teams/${remoteHub.teamId}/projects/${projectId}`, {
        method: 'DELETE',
        headers: { 'X-Omniko-Team-Token': remoteHub.teamToken },
      });
      if (r.ok) {
        await loadRemoteHubDetails(remoteHub);
        flash(L('Progetto scollegato dal team.', 'Project unlinked from team.'));
      }
      return;
    }
    if (!activeTeamId) return;
    const r = await fetch(getApi(`/api/teams/${activeTeamId}/projects/${projectId}`), { method: 'DELETE' });
    if (r.ok) {
      await loadLocalTeamDetails(activeTeamId);
      flash(L('Progetto scollegato (i file su disco restano intatti).', 'Project unlinked (disk files remain intact).'));
    }
  };

  const activeUser = users.find(u => u.id === activeUserId) || users[0];
  const activeTeam = teams.find(t => t.id === activeTeamId);
  const currentHostHint = typeof window !== 'undefined' ? window.location.origin : 'http://127.0.0.1:8000';

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 space-y-5">
      {/* Header + Server Mode Switch */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Users className="h-5 w-5 text-emerald-600" />
            <h1 className="text-xl font-semibold tracking-tight text-zinc-900">
              {L('Team & Collaborazione', 'Teams & Collaboration')}
            </h1>
          </div>
          <p className="text-sm text-zinc-500 mt-1">
            {L(
              'Canali separati, cartelle di progetto condivise e gestione dedicata di team e account.',
              'Dedicated team channels, shared project folders, and separate team & account management.',
            )}
          </p>
        </div>

        <div className="inline-flex rounded-full border border-[#ECE9E2] bg-white p-1 self-start sm:self-auto shrink-0">
          <button
            type="button"
            onClick={() => setMode('local')}
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold cursor-pointer transition-colors ${
              mode === 'local' ? 'ol-btn-primary' : 'text-zinc-600 hover:text-zinc-900'
            }`}
          >
            <Server className="h-3.5 w-3.5" />
            <span>{L('Questo Server', 'This Server')}</span>
          </button>
          <button
            type="button"
            onClick={() => setMode('remote')}
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold cursor-pointer transition-colors ${
              mode === 'remote' ? 'ol-btn-primary' : 'text-zinc-600 hover:text-zinc-900'
            }`}
          >
            <Globe className="h-3.5 w-3.5" />
            <span>{L('Team Hub Remoto', 'Remote Team Hub')}</span>
          </button>
        </div>
      </div>

      {/* Sub-navigation Tabs: Chat | Projects & Folders | Manage Teams (clearly separated!) */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#ECE9E2] pb-3">
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setSubTab('chat')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold cursor-pointer transition-colors ${
              subTab === 'chat'
                ? 'ol-btn-primary'
                : 'bg-white border border-[#ECE9E2] text-zinc-700 hover:bg-[#F3F1EA]'
            }`}
          >
            <MessageSquare className="h-3.5 w-3.5" />
            <span>{L('Canale & Chat', 'Channel & Chat')}</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('projects')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold cursor-pointer transition-colors ${
              subTab === 'projects'
                ? 'ol-btn-primary'
                : 'bg-white border border-[#ECE9E2] text-zinc-700 hover:bg-[#F3F1EA]'
            }`}
          >
            <FolderGit2 className="h-3.5 w-3.5" />
            <span>{L('Progetti & Cartelle', 'Projects & Folders')}</span>
          </button>
          {mode === 'local' && (
            <button
              type="button"
              onClick={() => setSubTab('manage')}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold cursor-pointer transition-colors ${
                subTab === 'manage'
                  ? 'ol-btn-primary'
                  : 'bg-white border border-[#ECE9E2] text-zinc-700 hover:bg-[#F3F1EA]'
              }`}
            >
              <Settings2 className="h-3.5 w-3.5" />
              <span>{L('Gestisci Team', 'Manage Teams')}</span>
            </button>
          )}
        </div>

        {/* Team selector pill when in Chat or Projects tab (Local mode) */}
        {mode === 'local' && subTab !== 'manage' && teams.length > 0 && (
          <div className="flex items-center gap-2">
            <span className="text-[11px] text-zinc-500">{L('Team attivo:', 'Active team:')}</span>
            <select
              value={activeTeamId}
              onChange={e => setActiveTeamId(e.target.value)}
              className="rounded-xl border border-[#ECE9E2] bg-white px-3 py-1.5 text-xs font-semibold text-zinc-900 cursor-pointer"
            >
              {teams.map(t => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.member_count})
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {(error || notice) && (
        <div className={`rounded-xl border px-3.5 py-2.5 text-xs font-medium ${error ? 'bg-red-500/10 border-red-500/30 text-red-700' : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700'}`}>
          {error || notice}
        </div>
      )}

      {/* ==================== REMOTE TEAM HUB NOT CONNECTED ==================== */}
      {mode === 'remote' && !remoteHub && (
        <section className="max-w-xl rounded-2xl border border-[#ECE9E2] bg-white p-5 space-y-4">
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-zinc-900 flex items-center gap-2">
              <Globe className="h-4 w-4 text-emerald-600" />
              {L('Unisciti a un Team Hub Remoto (LAN / Tailscale)', 'Join a Remote Team Hub (LAN / Tailscale)')}
            </h2>
            <p className="text-xs text-zinc-600 leading-relaxed">
              {L(
                'Continui a usare il TUO server Omniko locale per chat private, GPU e Salute. Solo questa scheda Team si sincronizza col PC Hub del team (con copia cache locale offline).',
                'Keep using YOUR local Omniko server for private chats, GPU, and Health. Only this Team tab syncs with the team’s Hub PC (with an offline local cache copy).',
              )}
            </p>
          </div>
          <div className="space-y-2.5 text-xs">
            <label className="block space-y-1">
              <span className="font-medium text-zinc-700">{L('Indirizzo Hub del team', 'Team Hub URL')}</span>
              <input
                type="url"
                value={joinHubUrl}
                onChange={e => setJoinHubUrl(e.target.value)}
                placeholder="https://teammate-pc.ts.net:8000"
                className="w-full rounded-xl border border-[#ECE9E2] bg-[#FBFAF7] px-3 py-2 text-xs font-mono text-zinc-900"
              />
            </label>
            <label className="block space-y-1">
              <span className="font-medium text-zinc-700">{L('Codice invito', 'Invite code')}</span>
              <input
                type="text"
                value={joinInviteCode}
                onChange={e => setJoinInviteCode(e.target.value)}
                placeholder="OMK-TEAM-..."
                className="w-full rounded-xl border border-[#ECE9E2] bg-[#FBFAF7] px-3 py-2 text-xs font-mono text-zinc-900"
              />
            </label>
            <label className="block space-y-1">
              <span className="font-medium text-zinc-700">{L('Il tuo nome nel team', 'Your display name in this team')}</span>
              <input
                type="text"
                value={joinDisplayName}
                onChange={e => setJoinDisplayName(e.target.value)}
                placeholder={L('es. Matteo', 'e.g. Alex')}
                className="w-full rounded-xl border border-[#ECE9E2] bg-[#FBFAF7] px-3 py-2 text-xs text-zinc-900"
              />
            </label>
          </div>
          <button
            type="button"
            disabled={joiningHub}
            onClick={() => void handleJoinRemoteHub()}
            className="w-full py-2.5 rounded-xl ol-btn-primary text-xs font-semibold cursor-pointer disabled:opacity-50"
          >
            {joiningHub ? L('Connessione...', 'Connecting...') : L('Unisciti al Team Hub', 'Join Team Hub')}
          </button>
        </section>
      )}

      {/* ==================== TAB 1: CHANNEL & CHAT ==================== */}
      {subTab === 'chat' && (mode === 'local' || remoteHub) && (
        <div className="grid grid-cols-1 lg:grid-cols-4 gap-4">
          {/* Compact members & status rail */}
          <aside className="rounded-2xl border border-[#ECE9E2] bg-white p-4 space-y-3 h-fit">
            {mode === 'remote' && remoteHub ? (
              <div className="space-y-2 pb-3 border-b border-[#ECE9E2]">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-zinc-900 truncate">{remoteHub.teamName}</span>
                  <span
                    className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border shrink-0 ${
                      remoteOfflineCache
                        ? 'bg-amber-500/10 text-amber-700 border-amber-500/30'
                        : 'bg-emerald-500/10 text-emerald-700 border-emerald-500/30'
                    }`}
                  >
                    {remoteOfflineCache ? L('Cache offline', 'Offline cache') : L('Sincronizzato', 'Synced')}
                  </span>
                </div>
                <div className="text-[10px] font-mono text-zinc-500 truncate">{remoteHub.hubUrl}</div>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => void loadRemoteHubDetails(remoteHub)}
                    className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg border border-[#ECE9E2] bg-[#FBFAF7] hover:bg-[#F3F1EA] py-1.5 text-[11px] font-medium text-zinc-700 cursor-pointer"
                  >
                    <RefreshCw className="h-3 w-3" />
                    {L('Sincronizza', 'Sync')}
                  </button>
                  <button
                    type="button"
                    onClick={handleDisconnectRemoteHub}
                    className="inline-flex items-center justify-center rounded-lg border border-red-500/30 bg-red-500/10 px-2.5 py-1.5 text-red-700 cursor-pointer"
                    title={L('Disconnetti Team Hub', 'Disconnect Team Hub')}
                  >
                    <Unplug className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-1.5 pb-3 border-b border-[#ECE9E2]">
                <div className="text-xs font-semibold text-zinc-800">{L('I tuoi Team', 'Your Teams')}</div>
                {teams.length === 0 ? (
                  <button
                    type="button"
                    onClick={() => setSubTab('manage')}
                    className="w-full py-2 px-3 rounded-xl ol-btn-primary text-xs font-semibold cursor-pointer"
                  >
                    + {L('Crea il primo Team', 'Create first Team')}
                  </button>
                ) : (
                  <div className="space-y-1">
                    {teams.map(tm => (
                      <button
                        key={tm.id}
                        type="button"
                        onClick={() => setActiveTeamId(tm.id)}
                        className={`w-full flex items-center justify-between rounded-xl px-2.5 py-1.5 text-left text-xs font-medium cursor-pointer ${
                          tm.id === activeTeamId
                            ? 'bg-emerald-500/15 text-emerald-700 border border-emerald-500/30'
                            : 'hover:bg-[#F3F1EA] text-zinc-700 border border-transparent'
                        }`}
                      >
                        <span className="truncate">{tm.name}</span>
                        <span className="text-[10px] opacity-70">{tm.member_count}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-zinc-700">{L('Membri', 'Members')}</h3>
                {mode === 'local' && (
                  <button
                    type="button"
                    onClick={() => setSubTab('manage')}
                    className="text-[10px] font-semibold text-[var(--ol-accent)] hover:underline cursor-pointer"
                  >
                    {L('Gestisci →', 'Manage →')}
                  </button>
                )}
              </div>
              {members.length === 0 ? (
                <p className="text-[11px] text-zinc-400">{L('Nessun membro', 'No members')}</p>
              ) : (
                members.map(m => (
                  <div key={m.user_id} className="flex items-center justify-between text-xs text-zinc-600">
                    <span className="flex items-center gap-1.5 truncate">
                      <span className="h-2 w-2 rounded-full shrink-0" style={{ backgroundColor: m.avatar_color }} />
                      <span className="truncate">{m.display_name}</span>
                    </span>
                    <span className="text-[10px] uppercase tracking-wider opacity-70">{m.role}</span>
                  </div>
                ))
              )}
            </div>
          </aside>

          {/* Main team chat area */}
          <section className="lg:col-span-3 rounded-2xl border border-[#ECE9E2] bg-white p-4 sm:p-5 flex flex-col gap-4 min-h-[420px]">
            {mode === 'local' && !activeTeam ? (
              <div className="flex-1 flex flex-col items-center justify-center text-center gap-3 py-8">
                <Users className="h-8 w-8 text-zinc-400" />
                <p className="text-sm text-zinc-500">
                  {L('Nessun team selezionato. Crea o gestisci un team nella scheda Gestisci Team.', 'No team selected. Create or manage teams in the Manage Teams tab.')}
                </p>
                <button
                  type="button"
                  onClick={() => setSubTab('manage')}
                  className="rounded-xl ol-btn-primary px-4 py-2 text-xs font-semibold cursor-pointer"
                >
                  {L('Vai a Gestisci Team', 'Go to Manage Teams')}
                </button>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between gap-2 border-b border-[#ECE9E2] pb-3 flex-wrap">
                  <div>
                    <h2 className="text-sm font-bold text-zinc-900">
                      {mode === 'remote' ? remoteHub?.teamName : activeTeam?.name}
                    </h2>
                    <p className="text-[11px] text-zinc-500">
                      {L('Canale team · @salute / @health è sempre bloccato per privacy.', 'Team channel · @health / @salute is always blocked for privacy.')}
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 border border-emerald-500/25 px-2.5 py-1 text-[10px] font-semibold text-emerald-700">
                    <ShieldCheck className="h-3 w-3" />
                    {mode === 'remote' ? L('Token isolato Team Hub', 'Scoped Team Hub Token') : L('100% Locale', '100% Local')}
                  </span>
                </div>

                <div className="flex-1 space-y-2.5 overflow-y-auto max-h-[340px] pr-1">
                  {messages.length === 0 ? (
                    <p className="text-xs text-zinc-400 py-8 text-center">
                      {L('Nessun messaggio ancora in questo canale.', 'No messages in this team channel yet.')}
                    </p>
                  ) : (
                    messages.map(msg => (
                      <div key={msg.id} className="rounded-xl bg-[#FBFAF7] border border-[#ECE9E2] px-3.5 py-2.5 text-xs">
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <span className="font-semibold text-zinc-900">{msg.sender_name}</span>
                          {msg.agent_mention && (
                            <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-700">
                              @{msg.agent_mention}
                            </span>
                          )}
                        </div>
                        <p className="text-zinc-700 whitespace-pre-wrap">{msg.content}</p>
                      </div>
                    ))
                  )}
                </div>

                <div className="flex gap-2">
                  <input
                    type="text"
                    value={chatInput}
                    onChange={e => setChatInput(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter') void handleSendMessage(); }}
                    placeholder={L('Scrivi al team (puoi taggare @coder, @casa...)', 'Message the team (you can tag @coder, @home...)')}
                    className="flex-1 rounded-xl border border-[#ECE9E2] bg-[#FBFAF7] px-3.5 py-2.5 text-xs text-zinc-900"
                  />
                  <button
                    type="button"
                    onClick={() => void handleSendMessage()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2.5 text-xs font-semibold cursor-pointer shrink-0"
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span>{L('Invia', 'Send')}</span>
                  </button>
                </div>
              </>
            )}
          </section>
        </div>
      )}

      {/* ==================== TAB 2: PROJECTS & FOLDERS ==================== */}
      {subTab === 'projects' && (mode === 'local' || remoteHub) && (
        <div className="space-y-4">
          {mode === 'local' && !activeTeam ? (
            <div className="rounded-2xl border border-[#ECE9E2] bg-white p-6 text-center space-y-3">
              <p className="text-sm text-zinc-500">{L('Crea prima un team in Gestisci Team.', 'Create a team first under Manage Teams.')}</p>
              <button type="button" onClick={() => setSubTab('manage')} className="rounded-xl ol-btn-primary px-4 py-2 text-xs font-semibold cursor-pointer">
                {L('Vai a Gestisci Team', 'Go to Manage Teams')}
              </button>
            </div>
          ) : (
            <>
              {/* Clear folder architecture explanation */}
              <div className="rounded-2xl border border-[#ECE9E2] bg-white p-4 flex items-start gap-3">
                <FolderOpen className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
                <div className="text-xs text-zinc-600 space-y-1">
                  <div className="font-semibold text-zinc-900">
                    {L('Come funzionano le cartelle di progetto nei Team', 'How Team Project folders work')}
                  </div>
                  <p>
                    {mode === 'local'
                      ? L(
                          'Su questo server puoi collegare una cartella già presente in Progetti oppure creare una cartella condivisa automatica in ~/OmnikoProjects/Teams/<team>/<progetto>. Tutti gli account su questo PC/LAN lavorano sulla stessa cartella senza duplicare file.',
                          'On this server you can link an existing Omniko Project folder or auto-create a shared folder under ~/OmnikoProjects/Teams/<team>/<project>. All local/LAN accounts collaborate on the same folder with zero file duplication.',
                        )
                      : L(
                          'In modalità Team Hub Remoto l’Hub salva l’elenco progetti condivisi e il link al repository Git/cartella; ogni membro sincronizza il codice sul proprio PC (es. via Git) mantenendo i propri file locali privati.',
                          'In Remote Team Hub mode the Hub tracks shared project entries and Git repo references; each teammate syncs files locally (e.g. via Git) while keeping personal files private.',
                        )}
                  </p>
                </div>
              </div>

              {/* Add / Link Team Project form */}
              <section className="rounded-2xl border border-[#ECE9E2] bg-white p-5 space-y-3.5">
                <h2 className="text-sm font-semibold text-zinc-900 flex items-center gap-2">
                  <FolderPlus className="h-4 w-4 text-emerald-600" />
                  <span>{L('Aggiungi o collega cartella di progetto', 'Add or link a project folder')}</span>
                </h2>

                {mode === 'local' && hostProjects.length > 0 && (
                  <label className="block space-y-1 text-xs">
                    <span className="font-medium text-zinc-700">
                      {L('Collega un progetto Omniko esistente (opzionale)', 'Link an existing Omniko project (optional)')}
                    </span>
                    <select
                      value={selectedHostProjectId}
                      onChange={e => {
                        const pid = e.target.value;
                        setSelectedHostProjectId(pid);
                        const found = hostProjects.find(p => p.id === pid);
                        if (found) {
                          setNewProjectName(found.name);
                          setNewProjectPath(found.root_path || found.path || '');
                        }
                      }}
                      className="w-full rounded-xl border border-[#ECE9E2] bg-[#FBFAF7] px-3 py-2 text-xs text-zinc-900"
                    >
                      <option value="">{L('— Oppure crea nuovo progetto team qui sotto —', '— Or create a new team project below —')}</option>
                      {hostProjects.map(hp => (
                        <option key={hp.id} value={hp.id}>
                          {hp.name} {hp.root_path || hp.path ? `(${hp.root_path || hp.path})` : ''}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <label className="space-y-1">
                    <span className="font-medium text-zinc-700">{L('Nome progetto', 'Project name')}</span>
                    <input
                      type="text"
                      value={newProjectName}
                      onChange={e => setNewProjectName(e.target.value)}
                      placeholder={L('es. App Mobile v3', 'e.g. Mobile App v3')}
                      className="w-full rounded-xl border border-[#ECE9E2] bg-[#FBFAF7] px-3 py-2 text-xs text-zinc-900"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium text-zinc-700">
                      {mode === 'local'
                        ? L('Percorso cartella o URL Git (vuoto = crea cartella automatica)', 'Folder path or Git URL (empty = auto-create folder)')
                        : L('URL Repository Git o riferimento condiviso', 'Git Repository URL or shared reference')}
                    </span>
                    <input
                      type="text"
                      value={newProjectPath}
                      onChange={e => setNewProjectPath(e.target.value)}
                      placeholder={mode === 'local' ? 'C:\\Projects\\my-app  /  https://github.com/...' : 'https://github.com/team/repo'}
                      className="w-full rounded-xl border border-[#ECE9E2] bg-[#FBFAF7] px-3 py-2 text-xs font-mono text-zinc-900"
                    />
                  </label>
                </div>

                {mode === 'local' && !newProjectPath.trim() && (
                  <label className="inline-flex items-center gap-2 text-xs text-zinc-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={createDiskFolder}
                      onChange={e => setCreateDiskFolder(e.target.checked)}
                    />
                    <span>
                      {L(
                        'Crea automaticamente la cartella dedicata su disco (~/OmnikoProjects/Teams/...)',
                        'Automatically create dedicated folder on disk (~/OmnikoProjects/Teams/...)',
                      )}
                    </span>
                  </label>
                )}

                <div>
                  <button
                    type="button"
                    onClick={() => void handleAddProject()}
                    className="inline-flex items-center gap-1.5 rounded-xl ol-btn-primary px-4 py-2 text-xs font-semibold cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{L('Aggiungi al Team', 'Add to Team')}</span>
                  </button>
                </div>
              </section>

              {/* List of team projects */}
              <section className="rounded-2xl border border-[#ECE9E2] bg-white p-5 space-y-3">
                <h2 className="text-sm font-semibold text-zinc-900">
                  {L('Progetti condivisi del Team', 'Shared Team Projects')} ({projects.length})
                </h2>
                {projects.length === 0 ? (
                  <p className="text-xs text-zinc-400 py-3">
                    {L('Nessun progetto ancora collegato a questo team.', 'No projects linked to this team yet.')}
                  </p>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {projects.map(p => (
                      <div key={p.id} className="rounded-xl border border-[#ECE9E2] bg-[#FBFAF7] p-3.5 flex items-start justify-between gap-2">
                        <div className="min-w-0 space-y-1">
                          <div className="flex items-center gap-1.5 text-xs font-bold text-zinc-900">
                            <FolderGit2 className="h-4 w-4 text-emerald-600 shrink-0" />
                            <span className="truncate">{p.name}</span>
                          </div>
                          {p.folder_path ? (
                            <div className="text-[11px] font-mono text-zinc-500 break-all">{p.folder_path}</div>
                          ) : (
                            <div className="text-[11px] text-zinc-400 italic">
                              {L('Nessuna cartella collegata', 'No folder linked')}
                            </div>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleDeleteProject(p.id)}
                          className="p-1.5 rounded-lg text-zinc-400 hover:text-red-700 hover:bg-red-500/10 cursor-pointer shrink-0"
                          title={L('Scollega progetto dal team (non cancella file)', 'Unlink project from team (keeps files)')}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </>
          )}
        </div>
      )}

      {/* ==================== TAB 3: MANAGE TEAMS & ACCOUNTS (DEDICATED) ==================== */}
      {subTab === 'manage' && mode === 'local' && (
        <div className="space-y-5">
          {/* 1. Create New Team Card */}
          <section className="rounded-2xl border border-[#ECE9E2] bg-white p-5 space-y-3">
            <h2 className="text-sm font-semibold text-zinc-900 flex items-center gap-2">
              <Plus className="h-4 w-4 text-emerald-600" />
              {L('Crea un nuovo Team', 'Create a New Team')}
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <input
                type="text"
                value={newTeamName}
                onChange={e => setNewTeamName(e.target.value)}
                placeholder={L('Nome team (es. Casa, Studio Dev...)', 'Team name (e.g. Home, Dev Lab...)')}
                className="rounded-xl border border-[#ECE9E2] bg-[#FBFAF7] px-3 py-2 text-xs text-zinc-900"
              />
              <input
                type="text"
                value={newTeamDesc}
                onChange={e => setNewTeamDesc(e.target.value)}
                placeholder={L('Descrizione breve (opzionale)', 'Short description (optional)')}
                className="rounded-xl border border-[#ECE9E2] bg-[#FBFAF7] px-3 py-2 text-xs text-zinc-900"
              />
              <button
                type="button"
                onClick={() => void handleCreateTeam()}
                className="rounded-xl ol-btn-primary px-4 py-2 text-xs font-semibold cursor-pointer"
              >
                {L('Crea Team', 'Create Team')}
              </button>
            </div>
          </section>

          {/* 2. Existing Teams List (Rename / Invite / Members / Delete) */}
          <section className="rounded-2xl border border-[#ECE9E2] bg-white p-5 space-y-4">
            <h2 className="text-sm font-semibold text-zinc-900">
              {L('Gestione Team esistenti', 'Manage Existing Teams')} ({teams.length})
            </h2>
            {teams.length === 0 ? (
              <p className="text-xs text-zinc-500">
                {L('Non hai ancora creato nessun team.', 'You have not created any teams yet.')}
              </p>
            ) : (
              <div className="space-y-3">
                {teams.map(tm => {
                  const isSelected = tm.id === activeTeamId;
                  const isEditing = editingTeamId === tm.id;
                  const isConfirmDelete = confirmDeleteTeamId === tm.id;
                  return (
                    <div
                      key={tm.id}
                      className={`rounded-2xl border p-4 space-y-3 ${
                        isSelected ? 'border-emerald-500/40 bg-[#FBFAF7]' : 'border-[#ECE9E2] bg-[#FBFAF7]'
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        {isEditing ? (
                          <div className="flex-1 flex flex-wrap gap-2">
                            <input
                              type="text"
                              value={editTeamName}
                              onChange={e => setEditTeamName(e.target.value)}
                              className="rounded-lg border border-[#ECE9E2] bg-white px-2.5 py-1.5 text-xs text-zinc-900"
                            />
                            <input
                              type="text"
                              value={editTeamDesc}
                              onChange={e => setEditTeamDesc(e.target.value)}
                              placeholder={L('Descrizione', 'Description')}
                              className="flex-1 min-w-[160px] rounded-lg border border-[#ECE9E2] bg-white px-2.5 py-1.5 text-xs text-zinc-900"
                            />
                            <button
                              type="button"
                              onClick={() => void handleSaveRenameTeam(tm.id)}
                              className="px-3 py-1.5 rounded-lg ol-btn-primary text-xs font-semibold cursor-pointer"
                            >
                              {L('Salva', 'Save')}
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingTeamId(null)}
                              className="px-2.5 py-1.5 rounded-lg border border-[#ECE9E2] bg-white text-xs text-zinc-600 cursor-pointer"
                            >
                              {L('Annulla', 'Cancel')}
                            </button>
                          </div>
                        ) : (
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-bold text-zinc-900">{tm.name}</span>
                              <span className="text-[10px] px-2 py-0.5 rounded-full bg-white border border-[#ECE9E2] text-zinc-600">
                                {tm.member_count} {L('membri', 'members')}
                              </span>
                            </div>
                            {tm.description && <p className="text-xs text-zinc-500 mt-0.5">{tm.description}</p>}
                          </div>
                        )}

                        {!isEditing && (
                          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                setActiveTeamId(tm.id);
                                void loadLocalTeamDetails(tm.id);
                              }}
                              className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium cursor-pointer ${
                                isSelected
                                  ? 'border-emerald-500 bg-emerald-500/15 text-emerald-700'
                                  : 'border-[#ECE9E2] bg-white text-zinc-700 hover:bg-[#F3F1EA]'
                              }`}
                            >
                              {isSelected ? L('Membri aperti', 'Members open') : L('Gestisci membri', 'Members')}
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleGenerateInvite(tm.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#ECE9E2] bg-white hover:bg-[#F3F1EA] text-xs font-medium text-zinc-700 cursor-pointer"
                            >
                              <Link2 className="h-3.5 w-3.5 text-emerald-600" />
                              {L('Invita Hub', 'Hub Invite')}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingTeamId(tm.id);
                                setEditTeamName(tm.name);
                                setEditTeamDesc(tm.description || '');
                              }}
                              className="p-1.5 rounded-lg border border-[#ECE9E2] bg-white hover:bg-[#F3F1EA] text-zinc-600 cursor-pointer"
                              title={L('Rinomina team', 'Rename team')}
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                            {isConfirmDelete ? (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteTeam(tm.id)}
                                  className="px-2.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer"
                                >
                                  {L('Conferma elimina', 'Confirm delete')}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteTeamId(null)}
                                  className="px-2 py-1.5 rounded-lg border border-[#ECE9E2] bg-white text-xs text-zinc-600 cursor-pointer"
                                >
                                  {L('No', 'No')}
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteTeamId(tm.id)}
                                className="p-1.5 rounded-lg border border-red-500/30 bg-red-500/10 hover:bg-red-500/20 text-red-700 cursor-pointer"
                                title={L('Elimina team', 'Delete team')}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Generated Hub Invite Code box */}
                      {generatedInvite?.teamId === tm.id && (
                        <div className="rounded-xl bg-white border border-emerald-500/35 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="space-y-0.5 min-w-0">
                            <div className="text-[11px] font-semibold text-emerald-700">
                              {L('Codice invito Team Hub (valido 7 giorni, accesso limitato solo a questo team):', 'Team Hub Invite Code (valid 7 days, strictly scoped to this team):')}
                            </div>
                            <div className="font-mono font-bold text-zinc-900 break-all">
                              {generatedInvite.code} · <span className="font-normal text-zinc-500">{currentHostHint}</span>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              void navigator.clipboard?.writeText(`Hub: ${currentHostHint}\nCode: ${generatedInvite.code}`);
                              setInviteCopied(true);
                            }}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#ECE9E2] bg-[#FBFAF7] hover:bg-[#F3F1EA] text-xs font-medium text-zinc-800 cursor-pointer shrink-0"
                          >
                            {inviteCopied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                            {inviteCopied ? L('Copiato', 'Copied') : L('Copia', 'Copy')}
                          </button>
                        </div>
                      )}

                      {/* Members editor for the selected team */}
                      {isSelected && (
                        <div className="pt-3 border-t border-[#ECE9E2] space-y-2.5">
                          <div className="text-xs font-semibold text-zinc-700">{L('Membri del Team', 'Team Members')}</div>
                          <div className="space-y-1.5">
                            {members.map(m => (
                              <div key={m.user_id} className="flex items-center justify-between rounded-lg bg-white border border-[#ECE9E2] px-3 py-1.5 text-xs">
                                <span className="flex items-center gap-2 min-w-0">
                                  <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ backgroundColor: m.avatar_color }} />
                                  <span className="font-medium text-zinc-900 truncate">{m.display_name}</span>
                                  <span className="text-[10px] uppercase tracking-wider text-zinc-500">{m.role}</span>
                                </span>
                                {m.role !== 'owner' && (
                                  <button
                                    type="button"
                                    onClick={() => void handleRemoveMember(m.user_id)}
                                    className="p-1 rounded-md text-zinc-400 hover:text-red-700 hover:bg-red-500/10 cursor-pointer"
                                    title={L('Rimuovi membro', 'Remove member')}
                                  >
                                    <UserMinus className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </div>
                            ))}
                          </div>
                          <div className="flex flex-wrap gap-2">
                            <select
                              value={newMemberId}
                              onChange={e => setNewMemberId(e.target.value)}
                              className="flex-1 min-w-[160px] rounded-xl border border-[#ECE9E2] bg-white px-3 py-1.5 text-xs text-zinc-800"
                            >
                              <option value="">{L('Aggiungi account locale...', 'Add local account...')}</option>
                              {users.map(u => (
                                <option key={u.id} value={u.id}>{u.display_name}</option>
                              ))}
                            </select>
                            <select
                              value={newMemberRole}
                              onChange={e => setNewMemberRole(e.target.value as 'editor' | 'viewer')}
                              className="rounded-xl border border-[#ECE9E2] bg-white px-2.5 py-1.5 text-xs text-zinc-800"
                            >
                              <option value="editor">editor</option>
                              <option value="viewer">viewer</option>
                            </select>
                            <button
                              type="button"
                              onClick={() => void handleAddMember()}
                              className="rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-3.5 py-1.5 text-xs font-semibold cursor-pointer"
                            >
                              {L('Aggiungi', 'Add')}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* 3. Local Accounts Management */}
          <section className="rounded-2xl border border-[#ECE9E2] bg-white p-5 space-y-4">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <h2 className="text-sm font-semibold text-zinc-900">
                {L('Account locali su questo server', 'Local accounts on this server')}
              </h2>
              {activeUser && (
                <span className="text-xs text-zinc-500">
                  {L('Attivo:', 'Active:')} <strong className="text-zinc-900">{activeUser.display_name}</strong>
                </span>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              {users.map(u => {
                const isActive = u.id === activeUserId;
                return (
                  <div
                    key={u.id}
                    className={`inline-flex items-center gap-1.5 rounded-full border pl-3 pr-1.5 py-1 text-xs font-medium ${
                      isActive
                        ? 'border-emerald-500 bg-emerald-500/15 text-emerald-700'
                        : 'border-[#ECE9E2] bg-[#FBFAF7] text-zinc-700'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => void handleSelectUser(u)}
                      className="inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ backgroundColor: u.avatar_color }} />
                      <span>{u.display_name}</span>
                      {u.has_pin && <Lock className="h-3 w-3 opacity-60" />}
                    </button>
                    {u.id !== 'default' && (
                      <button
                        type="button"
                        onClick={() => void handleDeleteUser(u.id)}
                        className="p-1 rounded-full text-zinc-400 hover:text-red-700 hover:bg-red-500/10 cursor-pointer"
                        title={L('Elimina profilo', 'Delete profile')}
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="flex flex-col sm:flex-row gap-2 pt-1">
              <input
                type="text"
                value={newUserName}
                onChange={e => setNewUserName(e.target.value)}
                placeholder={L('Nuovo account (es. Marco)', 'New account (e.g. Alex)')}
                className="flex-1 rounded-xl border border-[#ECE9E2] bg-[#FBFAF7] px-3 py-2 text-xs text-zinc-900"
              />
              <input
                type="password"
                value={newUserPin}
                onChange={e => setNewUserPin(e.target.value)}
                placeholder={L('Password / PIN (opz., min 4)', 'Password / PIN (opt., min 4)')}
                className="sm:w-52 rounded-xl border border-[#ECE9E2] bg-[#FBFAF7] px-3 py-2 text-xs text-zinc-900"
              />
              <button
                type="button"
                onClick={() => void handleCreateUser()}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 text-xs font-medium cursor-pointer shrink-0"
              >
                <UserPlus className="h-3.5 w-3.5" />
                <span>{L('Aggiungi account', 'Add account')}</span>
              </button>
            </div>
          </section>
        </div>
      )}

      {pinModalUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-xs rounded-2xl border border-[#ECE9E2] bg-white p-5 space-y-3 shadow-2xl">
            <h3 className="text-sm font-semibold text-zinc-900">
              {L(`Password / PIN per ${pinModalUser.display_name}`, `Password / PIN for ${pinModalUser.display_name}`)}
            </h3>
            <input
              type="password"
              value={pinAttempt}
              onChange={e => setPinAttempt(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') void handleVerifyPin(); }}
              placeholder={L('Inserisci password o PIN', 'Enter password or PIN')}
              autoFocus
              className="w-full rounded-xl border border-[#ECE9E2] bg-[#FBFAF7] px-3 py-2 text-sm text-zinc-900"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setPinModalUser(null)} className="px-3 py-1.5 rounded-lg text-xs text-zinc-600 hover:bg-[#F3F1EA] cursor-pointer">
                {L('Annulla', 'Cancel')}
              </button>
              <button type="button" onClick={() => void handleVerifyPin()} className="px-3 py-1.5 rounded-lg text-xs font-medium bg-emerald-600 text-white hover:bg-emerald-700 cursor-pointer">
                {L('Sblocca', 'Unlock')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
