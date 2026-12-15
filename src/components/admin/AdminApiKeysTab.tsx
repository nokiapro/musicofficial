import React, { useState, useEffect, useCallback } from 'react';
import {
  KeyRound,
  Plus,
  Copy,
  Check,
  Trash2,
  Eye,
  EyeOff,
  Power,
  RefreshCw,
  ShieldCheck,
  ShieldAlert,
  Play,
  Code2,
  Sparkles,
  Lock,
  Unlock,
  Smartphone,
  Link2,
  Save,
} from 'lucide-react';
import { ref, get, set, remove } from 'firebase/database';
import { auth, rtdb } from '../../services/firebase';
import { useMusic } from '../../context/MusicContext';
import { DEFAULT_APP_CUSTOM_SCHEME, sanitizeAppCustomScheme } from '../../utils/songPermalink';

export interface ApiKeyItem {
  id: string;
  name: string;
  key: string;
  keyHash: string;
  keyPreview: string;
  isActive: boolean;
  createdAt: string;
  createdBy: string;
  lastUsedAt: string | null;
  usageCount: number;
}

const TEST_ENDPOINTS = [
  { label: 'Kiểm tra Server Online (/api/v1/health)', path: '/api/v1/health' },
  { label: 'Trang chủ Phân Trang (/api/v1/home?page=1&limit=10)', path: '/api/v1/home?page=1&limit=10' },
  { label: 'Tìm kiếm tổng hợp (/api/v1/search?q=xuan&page=1&limit=10)', path: '/api/v1/search?q=xuan&page=1&limit=10' },
  { label: 'Danh sách bài hát gọn (/api/v1/songs?page=1&limit=10)', path: '/api/v1/songs?page=1&limit=10' },
  { label: 'Lọc bài hát Miễn Phí (/api/v1/songs?pricing=free&page=1&limit=10)', path: '/api/v1/songs?pricing=free&page=1&limit=10' },
  { label: 'Lọc bài hát Trả Phí (/api/v1/songs?pricing=paid&page=1&limit=10)', path: '/api/v1/songs?pricing=paid&page=1&limit=10' },
  { label: 'Thông tin tài khoản (/api/v1/me)', path: '/api/v1/me' },
  { label: 'Cài đặt nghe nhạc & Theme (/api/v1/me/settings)', path: '/api/v1/me/settings' },
  { label: 'Bài hát đã chặn (/api/v1/me/blocks)', path: '/api/v1/me/blocks' },
  { label: 'Playlist cá nhân (/api/v1/playlists?expand=songs&page=1&limit=10)', path: '/api/v1/playlists?expand=songs&page=1&limit=10' },
  { label: 'Lịch sử bài hát đã mua (/api/v1/purchases?page=1&limit=10)', path: '/api/v1/purchases?page=1&limit=10' },
  { label: 'Voucher đang hoạt động (/api/v1/vouchers)', path: '/api/v1/vouchers' },
  { label: 'Album nhạc hay (/api/v1/albums?page=1&limit=10)', path: '/api/v1/albums?page=1&limit=10' },
  { label: 'Ca sĩ & Tiểu sử (/api/v1/artists?page=1&limit=10)', path: '/api/v1/artists?page=1&limit=10' },
  { label: 'Chi tiết Ca sĩ XuanKen (/api/v1/artists/detail?name=XuanKen)', path: '/api/v1/artists/detail?name=XuanKen' },
  { label: 'Ca sĩ đang theo dõi (/api/v1/me/following-artists)', path: '/api/v1/me/following-artists' },
  { label: 'Bảng xếp hạng tuần & tổng (/api/v1/charts?page=1&limit=10)', path: '/api/v1/charts?page=1&limit=10' },
  { label: 'Cấu hình Web & Deep Link (/api/v1/site)', path: '/api/v1/site' },
  { label: 'Android App Links (/.well-known/assetlinks.json)', path: '/.well-known/assetlinks.json' },
  { label: 'Thông tin hệ thống (/api/v1/info)', path: '/api/v1/info' },
];

export const AdminApiKeysTab: React.FC = () => {
  const [keys, setKeys] = useState<ApiKeyItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [cloudSynced, setCloudSynced] = useState<boolean | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Create form
  const [newKeyName, setNewKeyName] = useState('');
  const [customKeyInput, setCustomKeyInput] = useState('');
  const [isCreating, setIsCreating] = useState(false);

  // Key UI states
  const [revealedKeys, setRevealedKeys] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [busyKeyId, setBusyKeyId] = useState<string | null>(null);

  // Live API Tester
  const [selectedTestKey, setSelectedTestKey] = useState('');
  const [selectedEndpoint, setSelectedEndpoint] = useState(TEST_ENDPOINTS[0].path);
  const [includeUserToken, setIncludeUserToken] = useState(true);
  const [isTesting, setIsTesting] = useState(false);
  const [testResult, setTestResult] = useState<{
    status: number;
    ok: boolean;
    body: string;
  } | null>(null);

  const { siteSettings, updateSiteSettings } = useMusic();
  const [appCustomScheme, setAppCustomScheme] = useState(
    siteSettings?.appCustomScheme || DEFAULT_APP_CUSTOM_SCHEME
  );
  const [androidPackageName, setAndroidPackageName] = useState(
    siteSettings?.androidPackageName || ''
  );
  const [androidSha256, setAndroidSha256] = useState(
    siteSettings?.androidSha256 || ''
  );
  const [iosBundleId, setIosBundleId] = useState(
    siteSettings?.iosBundleId || ''
  );
  const [autoOpenMobileApp, setAutoOpenMobileApp] = useState(
    siteSettings?.autoOpenMobileApp !== false
  );
  const [isSavingDeepLink, setIsSavingDeepLink] = useState(false);

  useEffect(() => {
    setAppCustomScheme(siteSettings?.appCustomScheme || DEFAULT_APP_CUSTOM_SCHEME);
    setAndroidPackageName(siteSettings?.androidPackageName || '');
    setAndroidSha256(siteSettings?.androidSha256 || '');
    setIosBundleId(siteSettings?.iosBundleId || '');
    setAutoOpenMobileApp(siteSettings?.autoOpenMobileApp !== false);
  }, [
    siteSettings?.appCustomScheme,
    siteSettings?.androidPackageName,
    siteSettings?.androidSha256,
    siteSettings?.iosBundleId,
    siteSettings?.autoOpenMobileApp,
  ]);

  const handleSaveDeepLinkConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingDeepLink(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await updateSiteSettings({
        appCustomScheme: sanitizeAppCustomScheme(appCustomScheme),
        androidPackageName: androidPackageName.trim(),
        androidSha256: androidSha256.trim(),
        iosBundleId: iosBundleId.trim(),
        autoOpenMobileApp,
      });
      setSuccessMsg('Đã lưu cấu hình Deep Link & App Links cho Mobile thành công!');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Lỗi lưu cấu hình Deep Link.');
    } finally {
      setIsSavingDeepLink(false);
    }
  };

  const getAdminAuthHeaders = async (): Promise<Record<string, string>> => {
    const token = await auth.currentUser?.getIdToken();
    if (!token) {
      throw new Error('Phiên đăng nhập Firebase Admin chưa sẵn sàng. Vui lòng đăng nhập lại.');
    }
    return {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    };
  };

  const safeParseJson = async (res: Response): Promise<{ isJson: boolean; data: any; rawText: string }> => {
    const rawText = await res.text();
    try {
      const data = JSON.parse(rawText);
      return { isJson: true, data, rawText };
    } catch {
      return { isJson: false, data: null, rawText };
    }
  };

  const sha256Hex = async (value: string): Promise<string> => {
    const encoded = new TextEncoder().encode(value);
    const digest = await crypto.subtle.digest('SHA-256', encoded);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  };

  const maskKeyPreview = (rawKey: string): string => {
    if (rawKey.length <= 12) {
      return `${rawKey.slice(0, 4)}••••${rawKey.slice(-2)}`;
    }
    return `${rawKey.slice(0, 10)}••••${rawKey.slice(-4)}`;
  };

  const generateRandomKey = (): string => {
    const chars = 'abcdef0123456789';
    const bytes = new Uint8Array(36);
    crypto.getRandomValues(bytes);
    let randomPart = '';
    for (let i = 0; i < bytes.length; i++) {
      randomPart += chars[bytes[i] % chars.length];
    }
    return `xk_live_${randomPart}`;
  };

  const fetchKeysFromRtdb = async (): Promise<ApiKeyItem[]> => {
    const snap = await get(ref(rtdb, 'api_keys'));
    if (!snap.exists()) return [];
    const val = snap.val() || {};
    const list: ApiKeyItem[] = Object.values(val)
      .filter((item: any) => item && item.id && item.keyHash)
      .map((item: any) => ({
        id: item.id,
        name: item.name || 'API Key',
        key: item.key || '',
        keyHash: item.keyHash,
        keyPreview: item.keyPreview || maskKeyPreview(item.key || ''),
        isActive: item.isActive !== false,
        createdAt: item.createdAt || new Date().toISOString(),
        createdBy: item.createdBy || auth.currentUser?.email || 'admin',
        lastUsedAt: item.lastUsedAt || null,
        usageCount: typeof item.usageCount === 'number' ? item.usageCount : 0,
      }));
    list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    return list;
  };

  const fetchKeys = useCallback(async () => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const headers = await getAdminAuthHeaders();
      const res = await fetch('/api/admin/keys', { headers });
      const parsed = await safeParseJson(res);

      if (parsed.isJson) {
        const data = parsed.data;
        if (!res.ok || !data.success) {
          throw new Error(data.error || 'Không thể tải danh sách API Key');
        }
        const list: ApiKeyItem[] = Array.isArray(data.keys) ? data.keys : [];
        setKeys(list);
        setCloudSynced(Boolean(data.cloudSynced));
        if (!selectedTestKey && list.length > 0) {
          const active = list.find((k) => k.isActive) || list[0];
          setSelectedTestKey(active.key);
        }
        return;
      }

      // Fallback when static hosting (e.g. Shared App URL) does not mount Node /api routes
      const rtdbList = await fetchKeysFromRtdb();
      setKeys(rtdbList);
      setCloudSynced(true);
      if (!selectedTestKey && rtdbList.length > 0) {
        const active = rtdbList.find((k) => k.isActive) || rtdbList[0];
        setSelectedTestKey(active.key);
      }
    } catch (err: any) {
      const msg = err?.message || 'Lỗi tải API Keys';
      if (msg.toLowerCase().includes('permission')) {
        setErrorMsg(
          'Firebase RTDB chưa mở quyền cho nhánh api_keys. Hãy mở tab "Rules Firebase", sao chép database.rules.json mới dán vào Firebase Console!'
        );
      } else {
        setErrorMsg(msg);
      }
    } finally {
      setIsLoading(false);
    }
  }, [selectedTestKey]);

  useEffect(() => {
    fetchKeys();
  }, [fetchKeys]);

  const handleGenerateRandomPreview = () => {
    const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
    let randomPart = '';
    const bytes = new Uint8Array(24);
    crypto.getRandomValues(bytes);
    for (let i = 0; i < bytes.length; i++) {
      randomPart += chars[bytes[i] % chars.length];
    }
    setCustomKeyInput(`xk_live_${randomPart}`);
  };

  const handleCreateKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newKeyName.trim()) {
      setErrorMsg('Vui lòng nhập tên gợi nhớ cho API Key.');
      return;
    }
    setIsCreating(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const trimmedName = newKeyName.trim();
      const trimmedCustom = customKeyInput.trim();
      const headers = await getAdminAuthHeaders();

      let created: ApiKeyItem | null = null;
      let synced = false;

      try {
        const res = await fetch('/api/admin/keys', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            name: trimmedName,
            customKey: trimmedCustom || undefined,
          }),
        });
        const parsed = await safeParseJson(res);
        if (parsed.isJson) {
          if (!res.ok || !parsed.data?.success) {
            throw new Error(parsed.data?.error || 'Không thể tạo API Key');
          }
          created = parsed.data.key;
          synced = Boolean(parsed.data.cloudSynced);
        }
      } catch (apiErr: any) {
        // Re-throw real backend validation/auth errors; fall back only if fetch/non-JSON
        if (apiErr?.message && !apiErr.message.includes('Failed to fetch')) {
          throw apiErr;
        }
      }

      // Direct Firebase RTDB fallback when /api/admin/keys isn't served (e.g., static Shared App URL)
      if (!created) {
        let finalKey = trimmedCustom;
        if (finalKey) {
          if (finalKey.length < 8 || finalKey.length > 128) {
            throw new Error('API Key tự nhập phải dài từ 8 đến 128 ký tự.');
          }
          if (!/^[a-zA-Z0-9_\-.]+$/.test(finalKey)) {
            throw new Error('API Key chỉ được chứa chữ cái, số, dấu gạch dưới (_), gạch ngang (-) hoặc dấu chấm (.).');
          }
        } else {
          finalKey = generateRandomKey();
        }

        const keyHash = await sha256Hex(finalKey);
        if (keys.some((k) => k.keyHash === keyHash)) {
          throw new Error('API Key này đã tồn tại. Vui lòng chọn key khác.');
        }

        const idBytes = new Uint8Array(6);
        crypto.getRandomValues(idBytes);
        const idHex = Array.from(idBytes)
          .map((b) => b.toString(16).padStart(2, '0'))
          .join('');

        created = {
          id: `key_${idHex}`,
          name: trimmedName,
          key: finalKey,
          keyHash,
          keyPreview: maskKeyPreview(finalKey),
          isActive: true,
          createdAt: new Date().toISOString(),
          createdBy: auth.currentUser?.email || 'admin',
          lastUsedAt: null,
          usageCount: 0,
        };

        await set(ref(rtdb, `api_keys/${created.id}`), created);
        await set(ref(rtdb, `api_key_hashes/${created.keyHash}`), {
          id: created.id,
          name: created.name,
          isActive: created.isActive,
          createdAt: created.createdAt,
          createdBy: created.createdBy,
        });
        synced = true;
      }

      setKeys((prev) => [created!, ...prev]);
      setRevealedKeys((prev) => ({ ...prev, [created!.id]: true }));
      setSelectedTestKey(created.key);
      setCloudSynced(synced);
      setNewKeyName('');
      setCustomKeyInput('');
      setSuccessMsg(`Đã tạo API Key "${created.name}" thành công!`);
    } catch (err: any) {
      const msg = err?.message || 'Lỗi tạo API Key';
      if (msg.toLowerCase().includes('permission')) {
        setErrorMsg(
          'Firebase RTDB đang chặn quyền ghi vào nhánh api_keys (PERMISSION_DENIED). Vui lòng mở tab "Rules Firebase" -> sao chép database.rules.json mới dán lên Firebase Console!'
        );
      } else {
        setErrorMsg(msg);
      }
    } finally {
      setIsCreating(false);
    }
  };

  const handleToggleActive = async (item: ApiKeyItem) => {
    setBusyKeyId(item.id);
    setErrorMsg(null);
    try {
      const nextActive = !item.isActive;
      const headers = await getAdminAuthHeaders();
      let updated: ApiKeyItem | null = null;

      try {
        const res = await fetch(`/api/admin/keys/${item.id}`, {
          method: 'PATCH',
          headers,
          body: JSON.stringify({ isActive: nextActive }),
        });
        const parsed = await safeParseJson(res);
        if (parsed.isJson) {
          if (!res.ok || !parsed.data?.success) {
            throw new Error(parsed.data?.error || 'Không thể cập nhật trạng thái API Key');
          }
          updated = parsed.data.key;
        }
      } catch (apiErr: any) {
        if (apiErr?.message && !apiErr.message.includes('Failed to fetch')) {
          throw apiErr;
        }
      }

      if (!updated) {
        updated = { ...item, isActive: nextActive };
        await set(ref(rtdb, `api_keys/${updated.id}`), updated);
        await set(ref(rtdb, `api_key_hashes/${updated.keyHash}`), {
          id: updated.id,
          name: updated.name,
          isActive: updated.isActive,
          createdAt: updated.createdAt,
          createdBy: updated.createdBy,
        });
      }

      setKeys((prev) => prev.map((k) => (k.id === item.id ? updated! : k)));
    } catch (err: any) {
      setErrorMsg(err?.message || 'Lỗi cập nhật trạng thái API Key');
    } finally {
      setBusyKeyId(null);
    }
  };

  const handleDeleteKey = async (item: ApiKeyItem) => {
    setBusyKeyId(item.id);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const headers = await getAdminAuthHeaders();
      let deletedByServer = false;

      try {
        const res = await fetch(`/api/admin/keys/${item.id}`, {
          method: 'DELETE',
          headers,
        });
        const parsed = await safeParseJson(res);
        if (parsed.isJson) {
          if (!res.ok || !parsed.data?.success) {
            throw new Error(parsed.data?.error || 'Không thể xóa API Key');
          }
          deletedByServer = true;
        }
      } catch (apiErr: any) {
        if (apiErr?.message && !apiErr.message.includes('Failed to fetch')) {
          throw apiErr;
        }
      }

      if (!deletedByServer) {
        await remove(ref(rtdb, `api_keys/${item.id}`));
        await remove(ref(rtdb, `api_key_hashes/${item.keyHash}`));
      }

      setKeys((prev) => prev.filter((k) => k.id !== item.id));
      if (selectedTestKey === item.key) {
        setSelectedTestKey('');
      }
      setSuccessMsg(`Đã thu hồi và xóa API Key "${item.name}".`);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Lỗi xóa API Key');
    } finally {
      setBusyKeyId(null);
    }
  };

  const copyToClipboard = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const runApiTest = async (withKey: boolean) => {
    setIsTesting(true);
    setTestResult(null);
    try {
      const headers: Record<string, string> = {};
      if (withKey && selectedTestKey) {
        headers['x-api-key'] = selectedTestKey;
      }
      if (withKey && includeUserToken && auth.currentUser) {
        const userIdToken = await auth.currentUser.getIdToken();
        if (userIdToken) {
          headers['x-user-token'] = userIdToken;
        }
      }
      const res = await fetch(selectedEndpoint, { headers });
      const text = await res.text();
      let formatted = text;
      let isValidJson = false;
      try {
        formatted = JSON.stringify(JSON.parse(text), null, 2);
        isValidJson = true;
      } catch {
        // keep raw
      }
      if (!isValidJson && res.status === 404) {
        formatted = JSON.stringify(
          {
            success: false,
            error:
              'Môi trường preview tĩnh (Shared App URL) không chạy Express Node.js backend cho endpoint /api/v1/*. API Key của bạn vẫn đã được lưu trên Firebase RTDB. Để test endpoint HTTP trực tiếp, hãy mở Development App URL hoặc chạy server Node.js (`npm run dev` / `npm start`).',
            rawResponse: text.slice(0, 120),
          },
          null,
          2
        );
      }
      setTestResult({
        status: res.status,
        ok: res.ok && isValidJson,
        body: formatted,
      });
      if (withKey && res.ok && isValidJson) {
        fetchKeys();
      }
    } catch (err: any) {
      setTestResult({
        status: 0,
        ok: false,
        body: err?.message || 'Lỗi kết nối API',
      });
    } finally {
      setIsTesting(false);
    }
  };

  const originUrl = typeof window !== 'undefined' ? window.location.origin : 'https://your-domain.com';
  const hostname = typeof window !== 'undefined' ? window.location.hostname : '';
  const isAiStudioDevOrPre =
    hostname.startsWith('ais-dev-') || hostname.startsWith('ais-pre-');
  const activeKeyForSample = selectedTestKey || 'YOUR_API_KEY';

  return (
    <div className="space-y-6">
      {isAiStudioDevOrPre && (
        <div className="p-4 rounded-2xl bg-amber-500/15 border border-amber-400/40 text-amber-200 text-xs space-y-1.5">
          <div className="font-black text-amber-300 flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span>Lưu ý quan trọng khi kết nối App Điện Thoại!</span>
          </div>
          <p className="leading-relaxed text-amber-100/90">
            Link xem trước hiện tại (<code className="px-1.5 py-0.5 rounded bg-black/40 text-amber-200">{originUrl}</code>) là môi trường preview của AI Studio: link <code className="text-white">ais-dev-*</code> chặn mọi app ngoài bằng cookie đăng nhập Google (<code className="text-red-300">302</code>), còn link <code className="text-white">ais-pre-*</code> chỉ chạy web tĩnh (<code className="text-red-300">404</code> với <code>/api/*</code>).
          </p>
          <p className="leading-relaxed text-amber-100/90">
            Để app điện thoại kết nối được, bạn cần <strong>Deploy (Publish)</strong> ứng dụng lên <strong>Cloud Run / VPS Node.js</strong> và lấy URL public sau khi deploy (kiểm tra bằng <code className="text-emerald-300">/api/v1/health</code> trả về <code>status: "online"</code>).
          </p>
        </div>
      )}

      {/* Banner explaining API rules */}
      <div className="p-4 sm:p-5 rounded-3xl bg-gradient-to-br from-purple-600/20 via-[#1b112c] to-emerald-500/10 border border-purple-500/30 shadow-xl space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-purple-500/20 border border-purple-400/30 flex items-center justify-center text-[#c273ed] shrink-0">
              <KeyRound className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-black text-white">
                Public API & Quản Lý API Key Riêng
              </h3>
              <p className="text-xs text-white/65">
                Mọi endpoint công khai đều bắt buộc có API Key do bạn tạo mới chạy được.
              </p>
            </div>
          </div>
          <div className="flex items-center justify-between sm:justify-end gap-2 flex-wrap">
            {cloudSynced !== null && (
              <span
                className={`px-3 py-1 rounded-full text-[11px] font-bold border ${
                  cloudSynced
                    ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                    : 'bg-amber-500/15 border-amber-500/30 text-amber-300'
                }`}
              >
                {cloudSynced ? 'Đã đồng bộ Server + Firebase' : 'Đang lưu trực tiếp trên Server'}
              </span>
            )}
            <button
              onClick={fetchKeys}
              disabled={isLoading}
              className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              <span>Làm mới</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1 text-xs">
          <div className="p-3 rounded-2xl bg-black/25 border border-white/10 flex items-start gap-2.5">
            <Lock className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold text-white">Chuẩn ZingMP3 / NCT + Proxy Có Chữ Ký</p>
              <p className="text-white/60 text-[11px] mt-0.5">
                API danh sách trả JSON siêu gọn. Khi phát mới gọi <code className="text-emerald-300">/songs/:id/stream</code> lấy <code className="text-amber-300">streamUrls</code> có chữ ký bảo mật (ẩn link gốc <code className="text-white/80">128/320</code>).
              </p>
            </div>
          </div>
          <div className="p-3 rounded-2xl bg-black/25 border border-white/10 flex items-start gap-2.5">
            <Unlock className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold text-white">1-Call Trang Chủ & Đồng Bộ Web</p>
              <p className="text-white/60 text-[11px] mt-0.5">
                Gọi <code className="text-emerald-300">/api/v1/home</code> 1 lần duy nhất tải toàn bộ trang chủ. Đăng nhập <code className="text-emerald-300">/auth/login</code> để mua bài, tải 128/320kbps & đồng bộ cài đặt.
              </p>
            </div>
          </div>
          <div className="p-3 rounded-2xl bg-black/25 border border-white/10 flex items-start gap-2.5">
            <ShieldCheck className="w-4 h-4 text-[#c273ed] shrink-0 mt-0.5" />
            <div>
              <p className="font-bold text-white">Bắt Buộc API Key + Playlist Riêng</p>
              <p className="text-white/60 text-[11px] mt-0.5">
                Thiếu key chặn <code className="text-red-300">401/403</code>. Không truyền <code className="text-purple-300">x-user-token</code> sẽ không lộ playlist & cài đặt cá nhân.
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Alerts */}
      {successMsg && (
        <div className="p-3.5 rounded-2xl bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 text-xs font-bold flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}
      {errorMsg && (
        <div className="p-3.5 rounded-2xl bg-red-500/15 border border-red-500/35 text-red-300 text-xs font-bold flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Create New API Key Form */}
      <form
        onSubmit={handleCreateKey}
        className="p-4 sm:p-5 rounded-2xl bg-[#170f23] border border-white/10 shadow-xl space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-sm font-bold text-white flex items-center gap-2">
            <Plus className="w-4 h-4 text-[#c273ed]" />
            <span>Tạo API Key Mới</span>
          </h4>
          <button
            type="button"
            onClick={handleGenerateRandomPreview}
            className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold text-purple-300 flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Gợi ý Key Ngẫu Nhiên</span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <label className="text-[11px] font-bold text-white/70 uppercase tracking-wider">
              Tên Ứng Dụng / Ghi Chú *
            </label>
            <input
              type="text"
              value={newKeyName}
              onChange={(e) => setNewKeyName(e.target.value)}
              placeholder="Ví dụ: App Mobile Flutter, Web Blog Nhạc..."
              className="w-full px-3.5 py-2.5 rounded-xl bg-black/40 border border-white/15 text-white text-xs focus:outline-none focus:border-[#9b4de0]"
              required
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-[11px] font-bold text-white/70 uppercase tracking-wider">
              Key Tự Nhập (Tùy chọn — bỏ trống để tự sinh)
            </label>
            <input
              type="text"
              value={customKeyInput}
              onChange={(e) => setCustomKeyInput(e.target.value)}
              placeholder="VD: xuanken_secret_2026 (tối thiểu 8 ký tự)"
              className="w-full px-3.5 py-2.5 rounded-xl bg-black/40 border border-white/15 text-white font-mono text-xs focus:outline-none focus:border-[#9b4de0]"
            />
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={isCreating}
            className="w-full sm:w-auto justify-center px-5 py-2.5 rounded-xl bg-[#9b4de0] hover:bg-[#8539c9] text-white text-xs font-bold flex items-center gap-2 shadow-lg shadow-[#9b4de0]/30 transition-all active:scale-95 disabled:opacity-50 cursor-pointer"
          >
            <KeyRound className="w-4 h-4" />
            <span>{isCreating ? 'Đang tạo API Key...' : 'Tạo API Key Ngay'}</span>
          </button>
        </div>
      </form>

      {/* API Keys List */}
      <div className="p-4 sm:p-5 rounded-2xl bg-[#170f23] border border-white/10 shadow-xl space-y-3">
        <div className="flex items-center justify-between">
          <h4 className="text-sm font-bold text-white">
            Danh Sách API Key Của Bạn ({keys.length})
          </h4>
        </div>

        {isLoading ? (
          <div className="py-8 text-center text-xs text-white/50">Đang tải danh sách API Key...</div>
        ) : keys.length === 0 ? (
          <div className="py-8 px-4 text-center rounded-2xl border border-dashed border-white/15 bg-black/20 space-y-2">
            <KeyRound className="w-8 h-8 text-white/25 mx-auto" />
            <p className="text-xs font-bold text-white/70">Chưa có API Key nào được tạo</p>
            <p className="text-[11px] text-white/45">
              Hiện tại toàn bộ API công khai đang khóa 100%. Hãy tạo 1 API Key ở form bên trên để bắt đầu gọi API.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {keys.map((item) => {
              const isRevealed = Boolean(revealedKeys[item.id]);
              const isBusy = busyKeyId === item.id;
              return (
                <div
                  key={item.id}
                  className="p-3.5 rounded-2xl bg-black/30 border border-white/10 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                >
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-sm text-white">{item.name}</span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          item.isActive
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                            : 'bg-red-500/20 text-red-300 border border-red-500/30'
                        }`}
                      >
                        {item.isActive ? 'Đang hoạt động' : 'Đã tạm khóa'}
                      </span>
                      <span className="text-[11px] text-white/45">
                        • {item.usageCount || 0} lượt gọi
                      </span>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap">
                      <code className="px-2.5 py-1 rounded-lg bg-black/50 border border-white/10 text-xs font-mono text-purple-200 break-all">
                        {isRevealed ? item.key : item.keyPreview}
                      </code>
                      <button
                        type="button"
                        onClick={() =>
                          setRevealedKeys((prev) => ({ ...prev, [item.id]: !isRevealed }))
                        }
                        className="p-1.5 rounded-lg bg-white/5 hover:bg-white/15 text-white/70 hover:text-white transition-colors cursor-pointer"
                        title={isRevealed ? 'Ẩn key' : 'Hiện đầy đủ key'}
                      >
                        {isRevealed ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => copyToClipboard(item.key, item.id)}
                        className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-bold text-white flex items-center gap-1 transition-colors cursor-pointer"
                      >
                        {copiedId === item.id ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-400" />
                            <span className="text-emerald-300">Đã copy</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>Copy Key</span>
                          </>
                        )}
                      </button>
                    </div>

                    <p className="text-[11px] text-white/40">
                      Tạo lúc: {new Date(item.createdAt).toLocaleString('vi-VN')}
                      {item.lastUsedAt
                        ? ` • Gọi gần nhất: ${new Date(item.lastUsedAt).toLocaleString('vi-VN')}`
                        : ''}
                    </p>
                  </div>

                  <div className="w-full lg:w-auto grid grid-cols-2 lg:flex items-center gap-2 shrink-0 pt-2 lg:pt-0 border-t border-white/5 lg:border-0">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleToggleActive(item)}
                      className={`justify-center px-3 py-2 lg:py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 ${
                        item.isActive
                          ? 'bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30'
                          : 'bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30'
                      }`}
                    >
                      <Power className="w-3.5 h-3.5" />
                      <span>{item.isActive ? 'Tạm Khóa' : 'Kích Hoạt'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleDeleteKey(item)}
                      className="justify-center px-3 py-2 lg:py-1.5 rounded-xl bg-red-500/15 hover:bg-red-500/25 text-red-300 border border-red-500/30 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Xóa</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Song Permalink & Mobile App Deep Link Configuration */}
      <form
        onSubmit={handleSaveDeepLinkConfig}
        className="p-4 sm:p-5 rounded-2xl bg-[#170f23] border border-white/10 shadow-xl space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-300 shrink-0">
              <Smartphone className="w-4 h-4" />
            </div>
            <div>
              <h4 className="text-sm font-bold text-white">
                Liên Kết Bài Hát Riêng & Mở Thẳng App Mobile (Deep Link / App Links)
              </h4>
              <p className="text-[11px] text-white/55">
                Link dạng <code className="text-purple-300">/ten-bai-hat-ca-si/MÃ_ID.html</code>. Trên Mobile có cài App sẽ tự mở vào App, chưa cài mở Web Mobile; trên PC mở giao diện PC.
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          <div className="space-y-1">
            <label className="text-[11px] font-bold text-white/70">Custom URL Scheme của App Mobile</label>
            <input
              type="text"
              value={appCustomScheme}
              onChange={(e) => setAppCustomScheme(e.target.value)}
              placeholder="xuankenmusic"
              className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/15 text-white font-mono text-xs focus:outline-none focus:border-emerald-400"
            />
            <p className="text-[10px] text-white/45">
              Ví dụ: <code className="text-emerald-300">{sanitizeAppCustomScheme(appCustomScheme)}://song/SONG_ID</code>
            </p>
          </div>

          <div className="space-y-1">
            <label className="text-[11px] font-bold text-white/70">Android Package Name (App ID)</label>
            <input
              type="text"
              value={androidPackageName}
              onChange={(e) => setAndroidPackageName(e.target.value)}
              placeholder="com.xuanken.music"
              className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/15 text-white font-mono text-xs focus:outline-none focus:border-emerald-400"
            />
            <p className="text-[10px] text-white/45">
              Điền để tự mở App Android khi bấm link & fallback về Web Mobile nếu chưa cài App.
            </p>
          </div>

          <div className="space-y-1">
            <label className="text-[11px] font-bold text-white/70">Android SHA-256 Cert Fingerprint (/.well-known/assetlinks.json)</label>
            <input
              type="text"
              value={androidSha256}
              onChange={(e) => setAndroidSha256(e.target.value)}
              placeholder="AA:BB:CC:11:22:..."
              className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/15 text-white font-mono text-xs focus:outline-none focus:border-emerald-400"
            />
          </div>

          <div className="space-y-1">
            <label className="text-[11px] font-bold text-white/70">iOS App ID / Bundle ID (Universal Links)</label>
            <input
              type="text"
              value={iosBundleId}
              onChange={(e) => setIosBundleId(e.target.value)}
              placeholder="TEAMID.com.xuanken.music"
              className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/15 text-white font-mono text-xs focus:outline-none focus:border-emerald-400"
            />
          </div>
        </div>

        <label className="flex items-center gap-2.5 p-2.5 rounded-xl bg-black/25 border border-white/10 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={autoOpenMobileApp}
            onChange={(e) => setAutoOpenMobileApp(e.target.checked)}
            className="w-4 h-4 rounded accent-emerald-500"
          />
          <div className="text-xs">
            <span className="font-bold text-white block">
              Tự động chuyển sang App trên Mobile khi truy cập link bài hát (.html)
            </span>
            <span className="text-[11px] text-white/55">
              Chỉ kích hoạt trên điện thoại khi đã cấu hình Android Package Name; trên PC luôn mở thẳng giao diện Web PC.
            </span>
          </div>
        </label>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex items-center gap-2 flex-wrap text-[11px]">
            <button
              type="button"
              onClick={() =>
                copyToClipboard(
                  `<intent-filter android:autoVerify="true">\n  <action android:name="android.intent.action.VIEW" />\n  <category android:name="android.intent.category.DEFAULT" />\n  <category android:name="android.intent.category.BROWSABLE" />\n  <data android:scheme="https" android:host="${hostname || 'your-domain.com'}" android:pathPattern="/.*/.*\\\\.html" />\n</intent-filter>\n<intent-filter>\n  <action android:name="android.intent.action.VIEW" />\n  <category android:name="android.intent.category.DEFAULT" />\n  <category android:name="android.intent.category.BROWSABLE" />\n  <data android:scheme="${sanitizeAppCustomScheme(appCustomScheme)}" android:host="song" />\n</intent-filter>`,
                  'copy-android-manifest'
                )
              }
              className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-cyan-300 font-bold flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              {copiedId === 'copy-android-manifest' ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Đã copy AndroidManifest</span>
                </>
              ) : (
                <>
                  <Link2 className="w-3.5 h-3.5" />
                  <span>Copy AndroidManifest Intent-Filter</span>
                </>
              )}
            </button>
          </div>
          <button
            type="submit"
            disabled={isSavingDeepLink}
            className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 shadow-md transition-colors disabled:opacity-50 cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{isSavingDeepLink ? 'Đang lưu...' : 'Lưu Cấu Hình Deep Link'}</span>
          </button>
        </div>
      </form>

      {/* Live API Tester + Docs */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        {/* Interactive Tester */}
        <div className="p-4 sm:p-5 rounded-2xl bg-[#170f23] border border-white/10 shadow-xl space-y-4">
          <h4 className="text-sm font-bold text-white flex items-center gap-2">
            <Play className="w-4 h-4 text-emerald-400" />
            <span>Kiểm Tra API Trực Tiếp</span>
          </h4>

          <div className="space-y-3">
            <div className="space-y-1">
              <label className="text-[11px] font-bold text-white/60">Chọn Endpoint</label>
              <select
                value={selectedEndpoint}
                onChange={(e) => setSelectedEndpoint(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/15 text-white text-xs focus:outline-none focus:border-[#9b4de0]"
              >
                {TEST_ENDPOINTS.map((ep) => (
                  <option key={ep.path} value={ep.path} className="bg-[#170f23]">
                    {ep.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-bold text-white/60">Chọn API Key để Test</label>
              <select
                value={selectedTestKey}
                onChange={(e) => setSelectedTestKey(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/15 text-white text-xs font-mono focus:outline-none focus:border-[#9b4de0]"
              >
                <option value="" className="bg-[#170f23]">
                  -- Chọn API Key --
                </option>
                {keys.map((k) => (
                  <option key={k.id} value={k.key} className="bg-[#170f23]">
                    {k.name} ({k.keyPreview}) {k.isActive ? '' : '[Đang khóa]'}
                  </option>
                ))}
              </select>
            </div>

            <label className="flex items-center gap-2.5 p-2.5 rounded-xl bg-black/25 border border-white/10 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={includeUserToken}
                onChange={(e) => setIncludeUserToken(e.target.checked)}
                className="w-4 h-4 rounded accent-[#9b4de0]"
              />
              <div className="text-xs">
                <span className="font-bold text-white block">
                  Gửi kèm tài khoản Web đang đăng nhập (x-user-token)
                </span>
                <span className="text-[11px] text-white/55">
                  Bật để test mở khóa bài đã mua + playlist cá nhân; tắt để giả lập khách chưa đăng nhập.
                </span>
              </div>
            </label>

            <div className="grid grid-cols-1 sm:flex items-center gap-2 flex-wrap">
              <button
                type="button"
                disabled={isTesting || !selectedTestKey}
                onClick={() => runApiTest(true)}
                className="justify-center px-4 py-2.5 sm:py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 transition-colors disabled:opacity-50 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                <span>Chạy Thử (Có Key)</span>
              </button>
              <button
                type="button"
                disabled={isTesting}
                onClick={() => runApiTest(false)}
                className="justify-center px-4 py-2.5 sm:py-2 rounded-xl bg-white/10 hover:bg-white/15 text-amber-300 text-xs font-bold flex items-center gap-1.5 transition-colors disabled:opacity-50 cursor-pointer"
              >
                <ShieldAlert className="w-3.5 h-3.5" />
                <span>Thử Gọi Không Key (Chặn 401)</span>
              </button>
            </div>
          </div>

          {testResult && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-white/70">Kết quả trả về:</span>
                <span
                  className={`px-2 py-0.5 rounded-full font-mono text-[11px] font-bold ${
                    testResult.ok
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : 'bg-red-500/20 text-red-300'
                  }`}
                >
                  HTTP {testResult.status}
                </span>
              </div>
              <pre className="p-3 rounded-xl bg-black/60 border border-white/10 text-[11px] font-mono text-purple-200 overflow-auto max-h-72 leading-relaxed">
                {testResult.body}
              </pre>
            </div>
          )}
        </div>

        {/* Code Examples & Endpoint Reference */}
        <div className="p-4 sm:p-5 rounded-2xl bg-[#170f23] border border-white/10 shadow-xl space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-sm font-bold text-white flex items-center gap-2">
              <Code2 className="w-4 h-4 text-[#c273ed]" />
              <span>Tài Liệu Tích Hợp App Mobile & Web</span>
            </h4>
            <button
              type="button"
              onClick={() =>
                copyToClipboard(
                  `// 1. Đăng nhập tài khoản chung Web (hoặc bỏ qua nếu chỉ xem khách)\nconst { idToken } = await fetch('${originUrl}/api/v1/auth/login', {\n  method: 'POST',\n  headers: { 'Content-Type': 'application/json', 'x-api-key': '${activeKeyForSample}' },\n  body: JSON.stringify({ email: 'user@example.com', password: '******' })\n}).then(r => r.json());\n\n// 2. Lấy toàn bộ Trang chủ chỉ với 1 Request (chuẩn ZingMP3/NCT)\nconst home = await fetch('${originUrl}/api/v1/home', {\n  headers: { 'x-api-key': '${activeKeyForSample}', 'x-user-token': idToken }\n}).then(r => r.json());\n\n// 3. Lấy link stream có chữ ký bảo mật khi bấm phát bài\nconst stream = await fetch('${originUrl}/api/v1/songs/SONG_ID/stream', {\n  headers: { 'x-api-key': '${activeKeyForSample}', 'x-user-token': idToken }\n}).then(r => r.json());\n// Phát URL: stream.data.streamUrls.default\n\n// 4. Mua bài hát mới trên App Mobile\nconst buyRes = await fetch('${originUrl}/api/v1/songs/SONG_ID/purchase', {\n  method: 'POST',\n  headers: { 'Content-Type': 'application/json', 'x-api-key': '${activeKeyForSample}', 'x-user-token': idToken },\n  body: JSON.stringify({ voucherCode: 'XUANKEN50' })\n}).then(r => r.json());`,
                  'sample-fetch'
                )
              }
              className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-bold text-white flex items-center gap-1 cursor-pointer"
            >
              {copiedId === 'sample-fetch' ? (
                <>
                  <Check className="w-3 h-3 text-emerald-400" />
                  <span>Đã copy</span>
                </>
              ) : (
                <>
                  <Copy className="w-3 h-3" />
                  <span>Copy Code</span>
                </>
              )}
            </button>
          </div>

          <div className="space-y-3 text-xs">
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <p className="text-white/70 font-bold">1. Khởi tạo Trang Chủ &amp; phân trang tải dần (/home):</p>
                <button
                  type="button"
                  onClick={() =>
                    copyToClipboard(
                      `GET ${originUrl}/api/v1/home?page=1&limit=10\nHeaders: { "x-api-key": "${activeKeyForSample}", "x-user-token": "(tùy chọn)" }`,
                      'doc-sec-1'
                    )
                  }
                  className="px-2 py-0.5 rounded-md bg-white/10 hover:bg-white/20 text-[10px] font-bold text-white/85 flex items-center gap-1 cursor-pointer shrink-0 transition-colors"
                >
                  {copiedId === 'doc-sec-1' ? (
                    <>
                      <Check className="w-3 h-3 text-emerald-400" />
                      <span className="text-emerald-300">Đã copy</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>
              <pre className="p-3 rounded-xl bg-black/60 border border-white/10 text-[11px] font-mono text-emerald-300 overflow-x-auto leading-relaxed">
{`GET ${originUrl}/api/v1/home?page=1&limit=10
Headers: { "x-api-key": "${activeKeyForSample}", "x-user-token": "(tùy chọn)" }
→ Trả về 10 mục/trang: songs, featuredAlbums, newReleases, topCharts, weeklyTop, freeSongs, paidSongs, artists + pricingSummary & pagination`}
              </pre>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <p className="text-white/70 font-bold">2. Đăng nhập chung Web &amp; lấy Stream URL có chữ ký (128 / 320):</p>
                <button
                  type="button"
                  onClick={() =>
                    copyToClipboard(
                      `POST ${originUrl}/api/v1/auth/login\nGET ${originUrl}/api/v1/songs/:id/stream`,
                      'doc-sec-2'
                    )
                  }
                  className="px-2 py-0.5 rounded-md bg-white/10 hover:bg-white/20 text-[10px] font-bold text-white/85 flex items-center gap-1 cursor-pointer shrink-0 transition-colors"
                >
                  {copiedId === 'doc-sec-2' ? (
                    <>
                      <Check className="w-3 h-3 text-emerald-400" />
                      <span className="text-emerald-300">Đã copy</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>
              <pre className="p-3 rounded-xl bg-black/60 border border-white/10 text-[11px] font-mono text-amber-200 overflow-x-auto leading-relaxed">
{`POST ${originUrl}/api/v1/auth/login  { email, password }
GET  ${originUrl}/api/v1/songs/:id/stream
→ Trả về streamUrls: { default, demo, mp3_128, mp3_320 } (hỗ trợ tua Range)`}
              </pre>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <p className="text-white/70 font-bold">3. Mua bài hát mới trực tiếp từ App Mobile:</p>
                <button
                  type="button"
                  onClick={() =>
                    copyToClipboard(
                      `POST ${originUrl}/api/v1/songs/:id/purchase\nHeaders: { "x-api-key": "${activeKeyForSample}", "x-user-token": userIdToken }\nBody: { "voucherCode": "XUANKEN50" }`,
                      'doc-sec-3'
                    )
                  }
                  className="px-2 py-0.5 rounded-md bg-white/10 hover:bg-white/20 text-[10px] font-bold text-white/85 flex items-center gap-1 cursor-pointer shrink-0 transition-colors"
                >
                  {copiedId === 'doc-sec-3' ? (
                    <>
                      <Check className="w-3 h-3 text-emerald-400" />
                      <span className="text-emerald-300">Đã copy</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>
              <pre className="p-3 rounded-xl bg-black/60 border border-white/10 text-[11px] font-mono text-purple-200 overflow-x-auto leading-relaxed">
{`POST ${originUrl}/api/v1/songs/:id/purchase
Headers: { "x-api-key": "${activeKeyForSample}", "x-user-token": userIdToken }
Body:    { "voucherCode": "XUANKEN50" } // Tùy chọn`}
              </pre>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <p className="text-white/70 font-bold">4. Đồng bộ dấu tích xanh Ca sĩ đã xác minh cho App Android:</p>
                <button
                  type="button"
                  onClick={() =>
                    copyToClipboard(`GET ${originUrl}/api/v1/artists?verified=true`, 'doc-sec-4')
                  }
                  className="px-2 py-0.5 rounded-md bg-white/10 hover:bg-white/20 text-[10px] font-bold text-white/85 flex items-center gap-1 cursor-pointer shrink-0 transition-colors"
                >
                  {copiedId === 'doc-sec-4' ? (
                    <>
                      <Check className="w-3 h-3 text-emerald-400" />
                      <span className="text-emerald-300">Đã copy</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>
              <pre className="p-3 rounded-xl bg-black/60 border border-white/10 text-[11px] font-mono text-emerald-300 overflow-x-auto leading-relaxed">
{`// Mỗi bài hát & album trả về từ /home, /songs, /albums, /charts, /search đều có sẵn:
{
  "artistVerified": true,              // true nếu có ít nhất 1 ca sĩ đã xác minh
  "verifiedArtists": ["XuanKen"],      // Danh sách tên ca sĩ có tích xanh trong bài
  "artistDetails": [
    { "id": "artist-xuanken-...", "name": "XuanKen", "isVerified": true, "avatarUrl": "..." }
  ]
}
// Ngoài ra /home và /artists trả về mảng "verifiedArtistNames": ["XuanKen", ...]
// và lọc riêng ca sĩ xác minh qua: GET ${originUrl}/api/v1/artists?verified=true`}
              </pre>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <p className="text-white/70 font-bold">5. API Thông Tin Ca Sĩ &amp; Theo Dõi cho App Mobile:</p>
                <button
                  type="button"
                  onClick={() =>
                    copyToClipboard(
                      `GET ${originUrl}/api/v1/artists?page=1&limit=10\nGET ${originUrl}/api/v1/artists/detail?name=XuanKen&page=1&limit=10\nPOST ${originUrl}/api/v1/artists/:idOrName/follow\nGET ${originUrl}/api/v1/me/following-artists`,
                      'doc-sec-5'
                    )
                  }
                  className="px-2 py-0.5 rounded-md bg-white/10 hover:bg-white/20 text-[10px] font-bold text-white/85 flex items-center gap-1 cursor-pointer shrink-0 transition-colors"
                >
                  {copiedId === 'doc-sec-5' ? (
                    <>
                      <Check className="w-3 h-3 text-emerald-400" />
                      <span className="text-emerald-300">Đã copy</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>
              <pre className="p-3 rounded-xl bg-black/60 border border-white/10 text-[11px] font-mono text-pink-200 overflow-x-auto leading-relaxed">
{`// Lấy danh sách ca sĩ (đã kèm đầy đủ details & biography):
GET ${originUrl}/api/v1/artists?page=1&limit=10

// Lấy chi tiết thông tin ca sĩ (Nghệ danh, Tên khai sinh, Ngày sinh, Quê quán, Khởi nghiệp, Số bài hát, Tiểu sử & Sự nghiệp):
GET ${originUrl}/api/v1/artists/detail?name=XuanKen&page=1&limit=10
// Trả về: stageName, isVerified, realName, birthDate, hometown, debutYear, songCount, songCountLabel: "Số bài hát", songCountText: "80 bài", bio, achievements, socialLinks, details, biography, songs

// Bật/tắt Theo dõi ca sĩ & xem danh sách ca sĩ đang theo dõi:
POST ${originUrl}/api/v1/artists/:idOrName/follow   { "follow": true } // cần x-user-token
GET  ${originUrl}/api/v1/me/following-artists`}
              </pre>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <p className="text-white/70 font-bold">6. Phân biệt &amp; lọc Bài Miễn Phí vs Bài Trả Phí cho App Mobile:</p>
                <button
                  type="button"
                  onClick={() =>
                    copyToClipboard(
                      `GET ${originUrl}/api/v1/songs?pricing=free&page=1&limit=10\nGET ${originUrl}/api/v1/songs?pricing=paid&page=1&limit=10`,
                      'doc-sec-6'
                    )
                  }
                  className="px-2 py-0.5 rounded-md bg-white/10 hover:bg-white/20 text-[10px] font-bold text-white/85 flex items-center gap-1 cursor-pointer shrink-0 transition-colors"
                >
                  {copiedId === 'doc-sec-6' ? (
                    <>
                      <Check className="w-3 h-3 text-emerald-400" />
                      <span className="text-emerald-300">Đã copy</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>
              <pre className="p-3 rounded-xl bg-black/60 border border-white/10 text-[11px] font-mono text-cyan-200 overflow-x-auto leading-relaxed">
{`// Mỗi bài hát trả về từ /home, /songs, /charts, /search, /artists/:id/songs đều có sẵn:
{
  "price": 0,                   // 0 = Miễn phí, > 0 = Giá VNĐ cần mua
  "isFree": true,               // true nếu bài miễn phí
  "isPaid": false,              // true nếu bài trả phí
  "pricingType": "free",        // "free" | "paid"
  "requiresPurchase": false,    // true nếu là bài trả phí & tài khoản chưa mua
  "hasFullAccess": true         // true -> được phát 128/320kbps & tải về không giới hạn 60s
}
// Lọc riêng bài miễn phí hoặc trả phí:
GET ${originUrl}/api/v1/songs?pricing=free&page=1&limit=10
GET ${originUrl}/api/v1/songs?pricing=paid&page=1&limit=10`}
              </pre>
            </div>

            {(() => {
              const endpointCatalog = [
                { method: 'GET', path: '/api/v1/health', desc: 'Kiểm tra server online' },
                { method: 'GET', path: '/api/v1/info', desc: 'Thông tin cấu hình API' },
                { method: 'GET', path: '/api/v1/home?page=1&limit=10', desc: 'Trang chủ 1-call' },
                { method: 'GET', path: '/api/v1/search?q=...&page=1&limit=10', desc: 'Tìm kiếm tổng hợp' },
                { method: 'POST', path: '/api/v1/auth/login', desc: 'Đăng nhập tài khoản Web' },
                { method: 'POST', path: '/api/v1/auth/refresh', desc: 'Làm mới token' },
                { method: 'GET|PATCH', path: '/api/v1/me', desc: 'Thông tin tài khoản' },
                { method: 'GET|PATCH', path: '/api/v1/me/settings', desc: 'Cài đặt nghe nhạc & Theme' },
                { method: 'POST', path: '/api/v1/me/likes', desc: 'Tim / bỏ tim bài hát' },
                { method: 'POST', path: '/api/v1/me/album-likes', desc: 'Tim / bỏ tim album' },
                { method: 'GET', path: '/api/v1/me/following-artists', desc: 'Ca sĩ đang theo dõi' },
                { method: 'GET|POST', path: '/api/v1/me/blocks', desc: 'Danh sách / chặn bài hát' },
                { method: 'DELETE', path: '/api/v1/me/blocks/:songId', desc: 'Bỏ chặn bài hát' },
                { method: 'GET', path: '/api/v1/songs?pricing=free|paid&page=1&limit=10', desc: 'Danh sách bài hát (kèm shareId, shareUrl, appDeepLink)' },
                { method: 'GET', path: '/api/v1/songs/resolve-link?url=...', desc: 'Giải mã link bài hát /:slug/:code.html hoặc deep link sang bài hát & stream' },
                { method: 'GET', path: '/api/v1/songs/:id', desc: 'Chi tiết bài hát (hỗ trợ cả song.id hoặc shareId)' },
                { method: 'GET', path: '/api/v1/songs/:id/share', desc: 'Lấy link chia sẻ chuẩn web (.html) & deep link app mobile' },
                { method: 'GET', path: '/api/v1/songs/:id/stream', desc: 'Lấy link stream có chữ ký (demo, 128, 320)' },
                { method: 'GET', path: '/api/v1/songs/:id/download', desc: 'Tải bài hát (128kbps / 320kbps)' },
                { method: 'GET', path: '/api/v1/stream/:id', desc: 'Proxy Range có chữ ký HMAC' },
                { method: 'POST', path: '/api/v1/songs/:id/play', desc: 'Ghi nhận lượt nghe' },
                { method: 'POST', path: '/api/v1/songs/:id/report', desc: 'Báo lỗi bài hát' },
                { method: 'POST', path: '/api/v1/songs/:id/purchase', desc: 'Mua bản quyền bài hát' },
                { method: 'GET|POST', path: '/api/v1/purchases?page=1&limit=10', desc: 'Lịch sử mua hàng' },
                { method: 'GET', path: '/api/v1/vouchers', desc: 'Danh sách voucher' },
                { method: 'GET', path: '/api/v1/vouchers/validate?code=...&songId=...', desc: 'Kiểm tra voucher' },
                { method: 'GET|POST', path: '/api/v1/playlists?page=1&limit=10', desc: 'Playlist cá nhân' },
                { method: 'GET|PATCH|DELETE', path: '/api/v1/playlists/:id?page=1&limit=10', desc: 'Chi tiết / sửa / xóa playlist' },
                { method: 'GET', path: '/api/v1/albums?page=1&limit=10', desc: 'Danh sách Album' },
                { method: 'GET', path: '/api/v1/albums/:id?page=1&limit=10', desc: 'Chi tiết Album' },
                { method: 'GET', path: '/api/v1/artists', desc: 'Danh sách ca sĩ' },
                { method: 'GET', path: '/api/v1/artists/detail?name=...', desc: 'Chi tiết ca sĩ theo tên' },
                { method: 'GET', path: '/api/v1/artists/:id', desc: 'Chi tiết ca sĩ theo ID' },
                { method: 'GET', path: '/api/v1/artists/:id/songs', desc: 'Bài hát của ca sĩ' },
                { method: 'POST', path: '/api/v1/artists/:id/follow', desc: 'Theo dõi ca sĩ' },
                { method: 'GET', path: '/api/v1/charts', desc: 'Bảng xếp hạng tuần & tổng' },
                { method: 'GET', path: '/api/v1/site', desc: 'Cấu hình website & Deep Link App' },
                { method: 'GET', path: '/.well-known/assetlinks.json', desc: 'File xác thực Android App Links' },
                { method: 'GET', path: '/.well-known/apple-app-site-association', desc: 'File xác thực iOS Universal Links' },
              ];
              const fullEndpointsCopyText = endpointCatalog
                .map((ep) => `${ep.method} ${ep.path}`)
                .join('\n');

              return (
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-white/70 font-bold">7. Danh sách đầy đủ Endpoints (hỗ trợ ?page=1&amp;limit=10):</p>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => copyToClipboard(originUrl, 'ep-base-url')}
                        className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-bold text-cyan-300 flex items-center gap-1 cursor-pointer transition-colors"
                        title="Copy Base URL máy chủ"
                      >
                        {copiedId === 'ep-base-url' ? (
                          <>
                            <Check className="w-3 h-3 text-emerald-400" />
                            <span className="text-emerald-300">Đã copy URL</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            <span>Copy Base URL</span>
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => copyToClipboard(fullEndpointsCopyText, 'ep-copy-all')}
                        className="px-2.5 py-1 rounded-lg bg-[#9b4de0]/30 hover:bg-[#9b4de0]/50 border border-[#9b4de0]/50 text-[11px] font-bold text-white flex items-center gap-1 cursor-pointer transition-colors"
                        title="Copy toàn bộ danh sách GET/POST Endpoints (không kèm tên miền)"
                      >
                        {copiedId === 'ep-copy-all' ? (
                          <>
                            <Check className="w-3 h-3 text-emerald-400" />
                            <span className="text-emerald-300">Đã copy tất cả</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            <span>Copy Tất Cả</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                  <div className="bg-black/40 rounded-xl border border-white/10 max-h-64 overflow-y-auto divide-y divide-white/5">
                    {endpointCatalog.map((ep, idx) => {
                      const copyKey = `ep-item-${idx}`;
                      const endpointCopyText = `${ep.method} ${ep.path}`;
                      return (
                        <div
                          key={`${ep.method}-${ep.path}`}
                          className="flex items-center justify-between gap-2 px-3 py-2 hover:bg-white/[0.04] transition-colors group"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2 font-mono text-[11px] flex-wrap">
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold shrink-0 ${
                                  ep.method.includes('POST')
                                    ? 'bg-amber-500/20 text-amber-300'
                                    : ep.method.includes('DELETE')
                                    ? 'bg-red-500/20 text-red-300'
                                    : ep.method.includes('PATCH')
                                    ? 'bg-purple-500/20 text-purple-300'
                                    : 'bg-emerald-500/20 text-emerald-300'
                                }`}
                              >
                                {ep.method}
                              </span>
                              <span className="text-white/90 break-all">{ep.path}</span>
                            </div>
                            <p className="text-[10px] text-white/45 mt-0.5">{ep.desc}</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => copyToClipboard(endpointCopyText, copyKey)}
                            className="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[10px] font-bold text-white/85 flex items-center gap-1 shrink-0 cursor-pointer transition-colors"
                            title={`Copy: ${endpointCopyText}`}
                          >
                            {copiedId === copyKey ? (
                              <>
                                <Check className="w-3 h-3 text-emerald-400" />
                                <span className="text-emerald-300">Đã copy</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3" />
                                <span>Copy</span>
                              </>
                            )}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })()}

            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <p className="text-white/70 font-bold">8. Tích hợp Link Bài Hát Riêng &amp; Deep Link App Mobile:</p>
                <button
                  type="button"
                  onClick={() =>
                    copyToClipboard(
                      `GET ${originUrl}/api/v1/songs/resolve-link?url=${encodeURIComponent(`${originUrl}/chi-con-anh-o-lai-xuanken/XK7A9M2B.html`)}\nGET ${originUrl}/api/v1/songs/:id/share`,
                      'doc-sec-8'
                    )
                  }
                  className="px-2 py-0.5 rounded-md bg-white/10 hover:bg-white/20 text-[10px] font-bold text-white/85 flex items-center gap-1 cursor-pointer shrink-0 transition-colors"
                >
                  {copiedId === 'doc-sec-8' ? (
                    <>
                      <Check className="w-3 h-3 text-emerald-400" />
                      <span className="text-emerald-300">Đã copy</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>
              <pre className="p-3 rounded-xl bg-black/60 border border-white/10 text-[11px] font-mono text-emerald-200 overflow-x-auto leading-relaxed">
{`// 1. Mọi bài hát trả về từ API đều có sẵn:
{
  "id": "song-1794905411356",
  "shareId": "XK7A9M2B",
  "slug": "chi-con-anh-o-lai-xuanken",
  "sharePath": "/chi-con-anh-o-lai-xuanken/XK7A9M2B.html",
  "shareUrl": "${originUrl}/chi-con-anh-o-lai-xuanken/XK7A9M2B.html",
  "appDeepLink": "${sanitizeAppCustomScheme(appCustomScheme)}://song/song-1794905411356?code=XK7A9M2B"
}

// 2. Khi App Mobile nhận được link web hoặc deep link, gọi 1 request để phát nhạc ngay:
GET ${originUrl}/api/v1/songs/resolve-link?url=<LINK_NHẬN_ĐƯỢC>
// → Trả về đầy đủ data bài hát + streamUrls (demo, mp3_128, mp3_320) + link chia sẻ`}
              </pre>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
