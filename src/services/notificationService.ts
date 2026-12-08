import { API_BASE_URL } from '../config';

export interface Notification {
    id: string;
    title: string | null;
    message: string;
    type: string;
    isRead: boolean;
    ticketId: string | null;
    createdAt: string;
    updatedAt: string;
}

const getAuthHeaders = (): HeadersInit => {
    try {
        const storedUser = localStorage.getItem('edgestone_user');
        const user = storedUser ? JSON.parse(storedUser) : null;
        if (user?.token) {
            return { Authorization: `Bearer ${user.token}` };
        }
    } catch (_) {
        // Ignore malformed localStorage payload
    }
    return {};
};

export const notificationService = {
    getStreamTicket: async (): Promise<string> => {
        const response = await fetch(`${API_BASE_URL}/api/notifications/stream-ticket`, {
            method: 'POST',
            headers: getAuthHeaders()
        });
        if (!response.ok) throw new Error('Failed to obtain notification stream ticket');
        const data = await response.json();
        if (!data?.ticket) throw new Error('Invalid stream ticket response');
        return data.ticket;
    },

    getNotifications: async (): Promise<Notification[]> => {
        const response = await fetch(`${API_BASE_URL}/api/notifications`, {
            headers: getAuthHeaders()
        });
        if (!response.ok) throw new Error('Failed to fetch notifications');
        return response.json();
    },

    markAsRead: async (id: string): Promise<Notification> => {
        const response = await fetch(`${API_BASE_URL}/api/notifications/${id}/read`, {
            method: 'PUT',
            headers: getAuthHeaders()
        });
        if (!response.ok) throw new Error('Failed to mark as read');
        return response.json();
    },

    markAllAsRead: async (): Promise<void> => {
        const response = await fetch(`${API_BASE_URL}/api/notifications/read-all`, {
            method: 'PUT',
            headers: getAuthHeaders()
        });
        if (!response.ok) throw new Error('Failed to mark all as read');
    }
};
