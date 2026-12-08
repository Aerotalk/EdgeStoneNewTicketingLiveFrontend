import { useState, useEffect } from 'react';
import { API_BASE_URL } from '../config';

const getAuthToken = (): string => {
    try {
        const storedUser = localStorage.getItem('edgestone_user');
        const parsed = storedUser ? JSON.parse(storedUser) : null;
        return parsed?.token || '';
    } catch (_) {
        return '';
    }
};

const normalizeProtectedAvatarUrl = (rawUrl: string): string | null => {
    // Convert legacy /uploads/profiles/<file> or new /api/upload/files/profiles/<file>
    // into an authenticated backend URL so protected profile images still render seamlessly.
    const legacyMatch = rawUrl.match(/\/uploads\/profiles\/([^/?#]+)/i);
    if (legacyMatch) {
        return `${API_BASE_URL}/api/upload/files/profiles/${encodeURIComponent(decodeURIComponent(legacyMatch[1]))}`;
    }
    const protectedMatch = rawUrl.match(/\/api\/upload\/files\/profiles\/([^/?#]+)/i);
    if (protectedMatch) {
        return `${API_BASE_URL}/api/upload/files/profiles/${encodeURIComponent(decodeURIComponent(protectedMatch[1]))}`;
    }
    return null;
};

export const useAvatar = (agentId: string | undefined) => {
    const [rawAvatarUrl, setRawAvatarUrl] = useState<string | null>(null);
    const [avatarUrl, setAvatarUrl] = useState<string | null>(null);

    useEffect(() => {
        if (!agentId) return;

        const loadAvatar = () => {
            const stored = localStorage.getItem(`edgestone_avatar_${agentId}`);
            setRawAvatarUrl(stored || null);
        };

        loadAvatar();

        // Listen for custom event
        const handleAvatarUpdate = (e: CustomEvent) => {
            if (e.detail.agentId === agentId) {
                setRawAvatarUrl(e.detail.url);
            }
        };

        window.addEventListener('avatarUpdate', handleAvatarUpdate as EventListener);
        return () => window.removeEventListener('avatarUpdate', handleAvatarUpdate as EventListener);
    }, [agentId]);

    useEffect(() => {
        if (!rawAvatarUrl) {
            setAvatarUrl(null);
            return;
        }

        // Block SVG data URLs defensively
        if (/^data:image\/svg\+xml/i.test(rawAvatarUrl.trim())) {
            setAvatarUrl(null);
            return;
        }

        const protectedUrl = normalizeProtectedAvatarUrl(rawAvatarUrl);
        if (!protectedUrl) {
            // Direct data:image/* (raster) or external https:// avatar URL
            setAvatarUrl(rawAvatarUrl);
            return;
        }

        let revoked = false;
        let objectUrl: string | null = null;
        const controller = new AbortController();

        const fetchProtectedAvatar = async () => {
            try {
                const token = getAuthToken();
                const res = await fetch(protectedUrl, {
                    headers: token ? { Authorization: `Bearer ${token}` } : {},
                    signal: controller.signal
                });
                if (!res.ok) throw new Error(`Avatar fetch failed (${res.status})`);
                const blob = await res.blob();
                if (revoked) return;
                objectUrl = URL.createObjectURL(blob);
                setAvatarUrl(objectUrl);
            } catch (_) {
                if (!revoked) setAvatarUrl(null);
            }
        };

        void fetchProtectedAvatar();

        return () => {
            revoked = true;
            controller.abort();
            if (objectUrl) {
                URL.revokeObjectURL(objectUrl);
            }
        };
    }, [rawAvatarUrl]);

    const updateAvatar = (url: string) => {
        if (!agentId) return;
        localStorage.setItem(`edgestone_avatar_${agentId}`, url);
        setRawAvatarUrl(url);
        window.dispatchEvent(new CustomEvent('avatarUpdate', { detail: { agentId, url } }));
    };

    return { avatarUrl, updateAvatar };
};
