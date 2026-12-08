import axios from 'axios';
import { API_BASE_URL } from '../config';

const ROADMAP_API_URL = `${API_BASE_URL}/api`;

const getAuthToken = (): string => {
    try {
        const storedUser = localStorage.getItem('edgestone_user');
        if (storedUser) {
            const parsed = JSON.parse(storedUser);
            if (parsed?.token) return parsed.token;
        }
    } catch (_) {
        // Ignore malformed localStorage payload
    }
    return localStorage.getItem('token') || '';
};

export const getRoadmapData = async () => {
    try {
        const token = getAuthToken();
        const response = await axios.get(`${ROADMAP_API_URL}/roadmap`, {
            headers: {
                ...(token ? { Authorization: `Bearer ${token}` } : {})
            }
        });
        return response.data;
    } catch (error) {
        console.error('Error fetching roadmap data:', error);
        throw error;
    }
};
