import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { useAuth } from './AuthContext';

export type WorkspaceTheme = 'default' | 'christmas';

interface ThemeContextType {
    theme: WorkspaceTheme;
    isChristmas: boolean;
    setTheme: (nextTheme: WorkspaceTheme) => void;
    toggleChristmasTheme: () => void;
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

const getStorageKey = (userId: string) => `edgestone_theme_${userId}`;

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const { user } = useAuth();
    const [theme, setThemeState] = useState<WorkspaceTheme>('default');

    // Load account-specific theme whenever the logged-in account changes
    useEffect(() => {
        if (!user?.id) {
            setThemeState('default');
            document.documentElement.classList.remove('christmas-theme');
            return;
        }

        try {
            const saved = localStorage.getItem(getStorageKey(user.id));
            if (saved === 'christmas') {
                setThemeState('christmas');
            } else {
                setThemeState('default');
            }
        } catch {
            setThemeState('default');
        }
    }, [user?.id]);

    // Sync opt-in class on <html> cleanly; removing it restores the default UI 100%
    useEffect(() => {
        const root = document.documentElement;
        if (theme === 'christmas' && user?.id) {
            root.classList.add('christmas-theme');
        } else {
            root.classList.remove('christmas-theme');
        }

        return () => {
            root.classList.remove('christmas-theme');
        };
    }, [theme, user?.id]);

    const setTheme = useCallback((nextTheme: WorkspaceTheme) => {
        setThemeState(nextTheme);
        if (user?.id) {
            try {
                if (nextTheme === 'default') {
                    localStorage.removeItem(getStorageKey(user.id));
                } else {
                    localStorage.setItem(getStorageKey(user.id), nextTheme);
                }
            } catch {
                // Ignore storage quota errors
            }
        }
    }, [user?.id]);

    const toggleChristmasTheme = useCallback(() => {
        setTheme(theme === 'christmas' ? 'default' : 'christmas');
    }, [theme, setTheme]);

    return (
        <ThemeContext.Provider
            value={{
                theme,
                isChristmas: theme === 'christmas' && Boolean(user?.id),
                setTheme,
                toggleChristmasTheme,
            }}
        >
            {children}
        </ThemeContext.Provider>
    );
};

export const useTheme = () => {
    const context = useContext(ThemeContext);
    if (context === undefined) {
        throw new Error('useTheme must be used within a ThemeProvider');
    }
    return context;
};
