import React, { useState, useEffect, useRef, useTransition, useMemo, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';

import {
    ChevronLeft,
    Mail,
    ChevronDown,
    CornerUpLeft,
    Reply as ReplyIcon,
    MoreVertical,
    User,
    X,
    Send,
    Paperclip,
    Plus,
    Minus,
    Loader2,
    PenLine,
    RefreshCw,
    Download,
    Lock
} from 'lucide-react';
import { toast } from 'react-hot-toast';
import { TicketInfoSidebar } from './TicketInfoSidebar';
import { API_BASE_URL } from '../../config';
import { NotificationDropdown } from '../../components/ui/NotificationDropdown';
import { DeleteConfirmModal } from '../../components/ui/DeleteConfirmModal';
import { EmailRecipientAutocomplete } from '../../components/ui/EmailRecipientAutocomplete';
import { RichMailComposer } from '../../components/ui/RichMailComposer';

import { ticketService, type Reply, type Ticket } from '../../services/ticketService';
import { signatureService, type Signature } from '../../services/signatureService';
import SignaturesPage from './SignaturesPage';

import { nowDateIST, nowTimeIST, formatDateWithTZ, formatTimeWithTZ } from '../../utils/dateUtils';
import { sanitizeEmailHtml } from '../../utils/sanitizeHtml';
import { vendorService } from '../../services/vendorService';
import { circuitService } from '../../services/circuitService';
import { clientService } from '../../services/clientService';
import { useAuth } from '../../contexts/AuthContext';
import { useDashboardData } from '../../contexts/DashboardDataContext';
import { GlobalClock } from '../../components/ui/GlobalClock';


// Clean HTML entity escaper
const escapeHtml = (str: string) => {
    return str
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
};

const formatFileSizeHelper = (bytes?: number) => {
    if (!bytes || isNaN(bytes)) return '';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

// Reconstruct legacy 8-column flattened tables (for existing historical tickets in DB)
const tryReconstructLegacyTable = (raw: string): string | null => {
    if (!raw) return null;
    const lines = raw.split(/\r?\n/).map(l => l.trim()).filter(l => l.length > 0);
    if (lines.length < 16) return null; // Needs at least 8 headers + at least 1 row of data

    const headerRegexes = [
        /^sr\s*number$/i,
        /^sr\s*created\s*date$/i,
        /^rfo\s*fault\s*type$/i,
        /^srrc$/i,
        /^vendor\s*name$/i,
        /^vendor\s*tt\s*details$/i,
        /^attributed\s*to$/i,
        /^rfo\s*resou?ltion\s*comment$/i
    ];

    let headerIdx = -1;
    for (let i = 0; i <= lines.length - 8; i++) {
        let match = true;
        for (let j = 0; j < 8; j++) {
            if (!headerRegexes[j].test(lines[i + j])) {
                match = false;
                break;
            }
        }
        if (match) {
            headerIdx = i;
            break;
        }
    }

    if (headerIdx === -1) return null;

    const headers = [
        'SRNumber',
        'SRCreatedDate',
        'RFOFaultType',
        'SRRC',
        'Vendor Name',
        'VendorTTDetails',
        'AttributedTo',
        'RFOResolutionComment'
    ];

    const beforeLines = lines.slice(0, headerIdx);
    const dataLines = lines.slice(headerIdx + 8);

    const rows: string[][] = [];
    let curIdx = 0;
    const afterLines: string[] = [];

    while (curIdx < dataLines.length) {
        const line0 = dataLines[curIdx];
        const line1 = dataLines[curIdx + 1];

        // Match starting line of a row (SRNumber digits and SRCreatedDate date pattern)
        const isRowStart = /^\d{5,}/.test(line0) && line1 && /\d{1,2}\/\d{1,2}\/\d{4}/.test(line1);

        if (!isRowStart) {
            afterLines.push(...dataLines.slice(curIdx));
            break;
        }

        if (curIdx + 7 > dataLines.length) {
            afterLines.push(...dataLines.slice(curIdx));
            break;
        }

        const row = [
            dataLines[curIdx],
            dataLines[curIdx + 1],
            dataLines[curIdx + 2],
            dataLines[curIdx + 3],
            dataLines[curIdx + 4],
            dataLines[curIdx + 5],
            dataLines[curIdx + 6]
        ];

        let commentParts = [dataLines[curIdx + 7] || ''];
        let scanIdx = curIdx + 8;
        while (scanIdx < dataLines.length) {
            const nextL0 = dataLines[scanIdx];
            const nextL1 = dataLines[scanIdx + 1];
            if (/^\d{5,}/.test(nextL0) && nextL1 && /\d{1,2}\/\d{1,2}\/\d{4}/.test(nextL1)) {
                break;
            }
            if (/^(thanks|regards|sincerely|cheers|best|warm|support)/i.test(nextL0)) {
                break;
            }
            commentParts.push(nextL0);
            scanIdx++;
        }
        row.push(commentParts.join(' '));
        rows.push(row);
        curIdx = scanIdx;
    }

    if (rows.length === 0) return null;

    const beforeHtml = beforeLines.length > 0 ? `<p class="mb-3">${beforeLines.map(escapeHtml).join('<br>')}</p>` : '';
    const afterHtml = afterLines.length > 0 ? `<p class="mt-3">${afterLines.map(escapeHtml).join('<br>')}</p>` : '';

    const tableRowsHtml = rows.map(r => `
        <tr>
            <td style="font-weight: 700; color: #b91c1c;">${escapeHtml(r[0])}</td>
            <td style="color: #b91c1c; white-space: nowrap;">${escapeHtml(r[1])}</td>
            <td style="color: #b91c1c;">${escapeHtml(r[2])}</td>
            <td style="color: #b91c1c;">${escapeHtml(r[3])}</td>
            <td style="font-weight: 500;">${escapeHtml(r[4])}</td>
            <td style="font-family: monospace; font-weight: 600;">${escapeHtml(r[5])}</td>
            <td>${escapeHtml(r[6])}</td>
            <td style="max-width: 450px; font-size: 12px; line-height: 1.45;">${escapeHtml(r[7])}</td>
        </tr>
    `).join('');

    return `
        ${beforeHtml}
        <div class="edgestone-table-container">
            <table class="edgestone-table">
                <thead>
                    <tr style="background-color: #fef08a; border-bottom: 2px solid #eab308;">
                        ${headers.map(h => `<th style="background-color: #fef08a; color: #854d0e; font-weight: 700; border: 1px solid #fde047;">${h}</th>`).join('')}
                    </tr>
                </thead>
                <tbody>
                    ${tableRowsHtml}
                </tbody>
            </table>
        </div>
        ${afterHtml}
    `;
};

// Wrap unwrapped HTML tables and inject table classes
const enhanceHtmlTables = (html: string): string => {
    let output = html;
    output = output.replace(/<table(?!\s+class=['"][^'"]*edgestone-table)/gi, '<table class="edgestone-table"');
    if (!output.includes('edgestone-table-container')) {
        output = output.replace(/(<table[\s\S]*?<\/table>)/gi, '<div class="edgestone-table-container">$1</div>');
    }
    return output;
};

// Outlook Message Enhancer: Highlights @mentions as blue pills and styles Outlook quoted history blocks
const enhanceOutlookFormatting = (html: string): string => {
    if (!html) return '';
    let formatted = html;

    // 1. Outlook Mention Badges: @username (e.g. @rajeshkj in reference screenshot)
    formatted = formatted.replace(
        /(^|[\s>(])@([a-zA-Z0-9_.-]+)(?=[\s<.,!?:;)"]|$)/g,
        '$1<span class="inline-flex items-center px-2 py-0.5 rounded text-[13px] font-semibold bg-[#e0f2fe] text-[#0369a1] border border-[#bae6fd]/60">@$2</span>'
    );

    // 2. Outlook OWA mention links: <a id="OWAAME..." ...>@Name</a> or mailto with @
    formatted = formatted.replace(
        /<a\b([^>]*\bid=["']?OWAAME[^"']*["']?[^>]*)>(.*?)<\/a>/gi,
        '<span class="inline-flex items-center px-2 py-0.5 rounded text-[13px] font-semibold bg-[#e0f2fe] text-[#0369a1] border border-[#bae6fd]/60">$2</span>'
    );

    // 3. Outlook Quoted Email Headers (Screenshot 2: From, Sent, To, Cc, Subject)
    formatted = formatted.replace(
        /(?:<p>|<br\s*\/?>)?\s*(?:<b>From:<\/b>|From:)\s*([^<]+)<br\s*\/?>\s*(?:<b>Sent:<\/b>|Sent:)\s*([^<]+)<br\s*\/?>\s*(?:<b>To:<\/b>|To:)\s*([^<]+)(?:<br\s*\/?>\s*(?:<b>Cc:<\/b>|Cc:)\s*([^<]+))?<br\s*\/?>\s*(?:<b>Subject:<\/b>|Subject:)\s*([^<]+)/gi,
        (_, fromVal, sentVal, toVal, ccVal, subjVal) => {
            return `
            <div class="mt-6 pt-4 border-t border-gray-200/90 text-[13px] text-gray-700 bg-gray-50/70 p-4 rounded-xl space-y-1">
                <div><b class="text-gray-900 font-bold">From:</b> ${fromVal.trim()}</div>
                <div><b class="text-gray-900 font-bold">Sent:</b> ${sentVal.trim()}</div>
                <div><b class="text-gray-900 font-bold">To:</b> ${toVal.trim()}</div>
                ${ccVal ? `<div><b class="text-gray-900 font-bold">Cc:</b> ${ccVal.trim()}</div>` : ''}
                <div><b class="text-gray-900 font-bold">Subject:</b> ${subjVal.trim()}</div>
            </div>`;
        }
    );

    return formatted;
};

// Universal Message Body Renderer for HTML Tables, Legacy Flattened Tables, and Plain Text
const MessageBodyRenderer: React.FC<{ text?: string; rawHtml?: string }> = ({ text, rawHtml }) => {
    const content = useMemo(() => {
        if (!text && !rawHtml) {
            return { type: 'empty' };
        }

        const candidate = rawHtml || text || '';

        // 1. If HTML table exists
        if (/<table[\s>]/i.test(candidate)) {
            return {
                type: 'html',
                html: enhanceOutlookFormatting(enhanceHtmlTables(candidate))
            };
        }

        // 2. If legacy flattened 8-header table
        const reconstructed = tryReconstructLegacyTable(text || '');
        if (reconstructed) {
            return {
                type: 'html',
                html: enhanceOutlookFormatting(reconstructed)
            };
        }

        // 3. If formatted HTML
        if (/<(p|br|div|span|b|strong|i|em|ul|ol|li|a)\b[^>]*>/i.test(candidate)) {
            return {
                type: 'html',
                html: enhanceOutlookFormatting(candidate)
            };
        }

        // 4. Default plain text (convert newlines and enhance mentions)
        return {
            type: 'html',
            html: enhanceOutlookFormatting(escapeHtml(text || '').replace(/\n/g, '<br>'))
        };
    }, [text, rawHtml]);

    if (content.type === 'empty') {
        return <p className="italic text-gray-400">No message content available</p>;
    }

    return (
        <div
            className="text-[14px] text-gray-700 leading-relaxed font-normal space-y-3 break-words [&_table]:my-2"
            dangerouslySetInnerHTML={{ __html: sanitizeEmailHtml(content.html || '') }}
        />
    );
};

const getAttachmentAuthToken = (): string => {
    try {
        const storedUser = localStorage.getItem('edgestone_user');
        const parsed = storedUser ? JSON.parse(storedUser) : null;
        return parsed?.token || '';
    } catch (_) {
        return '';
    }
};

// Reusable Attachment Item Renderer with specific support and badge for attached email items (.eml/.msg)
const AttachmentItemRenderer: React.FC<{ att: any; index: number }> = ({ att, index }) => {
    const fileName = att.originalName || att.filename || att.name || 'Attachment';
    const isLegacy = !att.url && !att.filename && att.contentBytes;
    const isExceeded = !!att.exceededLimit || !!att.error;
    const isEmailAttachment = fileName.toLowerCase().endsWith('.eml') ||
        fileName.toLowerCase().endsWith('.msg') ||
        att.mimeType === 'message/rfc822' ||
        att.contentType === 'message/rfc822';
    const apiBase = API_BASE_URL;

    let downloadUrl = '#';
    if (att.filename) {
        downloadUrl = `${apiBase}/api/upload/attachments/${encodeURIComponent(att.filename)}/download?name=${encodeURIComponent(fileName)}`;
    } else if (att.downloadUrl) {
        downloadUrl = att.downloadUrl.startsWith('http://localhost:5000') && apiBase
            ? att.downloadUrl.replace('http://localhost:5000', apiBase)
            : (att.downloadUrl.startsWith('/') ? `${apiBase}${att.downloadUrl}` : att.downloadUrl);
    } else if (att.url) {
        // Rewrite legacy unauthenticated /uploads/attachments/<file> URLs to authenticated download route
        const legacyUploadMatch = String(att.url).match(/\/uploads\/attachments\/([^/?#]+)/i);
        if (legacyUploadMatch) {
            downloadUrl = `${apiBase}/api/upload/attachments/${encodeURIComponent(decodeURIComponent(legacyUploadMatch[1]))}/download?name=${encodeURIComponent(fileName)}`;
        } else {
            downloadUrl = att.url.startsWith('http://localhost:5000') && apiBase
                ? att.url.replace('http://localhost:5000', apiBase)
                : (att.url.startsWith('/') ? `${apiBase}${att.url}` : att.url);
        }
    }

    const handleDownload = async (e: React.MouseEvent) => {
        e.preventDefault();
        if (isExceeded) {
            alert(`Unable to download: ${att.error || 'File exceeded system size limit of 25MB'}`);
            return;
        }

        if (isLegacy) {
            const link = document.createElement('a');
            link.href = `data:${att.mimeType || 'application/octet-stream'};base64,${att.contentBytes}`;
            link.download = fileName;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            return;
        }

        if (!downloadUrl || downloadUrl === '#') {
            toast.error('Attachment download URL is unavailable.');
            return;
        }

        try {
            const token = getAttachmentAuthToken();
            const response = await fetch(downloadUrl, {
                method: 'GET',
                headers: token ? { Authorization: `Bearer ${token}` } : {}
            });

            if (!response.ok) {
                throw new Error(response.status === 401 ? 'Session expired. Please sign in again.' : `Download failed (${response.status})`);
            }

            const blob = await response.blob();
            const blobUrl = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = blobUrl;
            link.download = fileName;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            setTimeout(() => URL.revokeObjectURL(blobUrl), 10000);
        } catch (err: any) {
            console.error('Authenticated attachment download failed:', err);
            toast.error(err?.message || 'Failed to download attachment');
        }
    };

    return (
        <div key={index} className="flex items-center gap-2">
            <button
                type="button"
                onClick={handleDownload}
                className={`flex items-center gap-2.5 px-3 py-2 rounded-lg border transition-all text-left group ${
                    isExceeded 
                        ? 'bg-red-50/70 border-red-200 text-red-600 cursor-not-allowed' 
                        : isEmailAttachment
                            ? 'bg-amber-50/70 border-amber-200 hover:bg-amber-100/70 text-gray-800 cursor-pointer shadow-sm'
                            : 'bg-gray-50 border-gray-100 hover:bg-orange-50/50 hover:border-orange-200 text-gray-700 cursor-pointer shadow-sm'
                }`}
                title={isExceeded ? att.error : `Click to download ${fileName}`}
            >
                {isEmailAttachment ? (
                    <Mail size={15} className={isExceeded ? 'text-red-400' : 'text-amber-600 group-hover:text-amber-700 flex-shrink-0'} />
                ) : (
                    <Paperclip size={14} className={isExceeded ? 'text-red-400' : 'text-gray-400 group-hover:text-orange-500 flex-shrink-0'} />
                )}
                <div className="flex flex-col">
                    <div className="flex items-center gap-2">
                        <span className={`text-[13px] font-medium max-w-[260px] truncate ${isExceeded ? 'text-red-700 line-through' : isEmailAttachment ? 'text-amber-900 group-hover:text-amber-950 font-semibold group-hover:underline' : 'text-blue-600 group-hover:text-orange-600 group-hover:underline'}`}>
                            {fileName}
                        </span>
                        {isEmailAttachment && (
                            <span className="text-[10px] text-amber-700 font-bold bg-amber-100 px-1.5 py-0.5 rounded border border-amber-300">
                                Attached Email
                            </span>
                        )}
                        {att.size && (
                            <span className="text-[10px] text-gray-400 font-semibold bg-gray-100 px-1.5 py-0.5 rounded">
                                {formatFileSizeHelper(att.size)}
                            </span>
                        )}
                    </div>
                    {isExceeded ? (
                        <span className="text-[11px] text-red-500 font-medium">⚠️ {att.error}</span>
                    ) : (
                        <span className={`text-[10px] flex items-center gap-1 ${isEmailAttachment ? 'text-amber-700 group-hover:text-amber-800 font-medium' : 'text-gray-400 group-hover:text-orange-500'}`}>
                            <Download size={10} /> {isEmailAttachment ? 'Click to open / download attached email' : 'Click to download'}
                        </span>
                    )}
                </div>
            </button>
        </div>
    );
};

interface UITicket extends Ticket {
    name: string;
    isMaintenance?: boolean;
}

interface TicketReplyViewProps {
    ticket: UITicket;
    onBack: () => void;
}

export const TicketReplyView: React.FC<TicketReplyViewProps> = ({ ticket, onBack }) => {
    const dashboardData = useDashboardData();
    const [, startTransition] = useTransition();
    const [searchParams] = useSearchParams();
    const tabParam = searchParams.get('tab');
    const [activeTab, setActiveTab] = useState<string>(() => {
        if (tabParam === 'vendor' || tabParam?.startsWith('vendor_')) return tabParam;
        return ticket.ticketType === 'Vendor' ? 'vendor' : 'client';
    });
    const [ticketCircuit, setTicketCircuit] = useState<any>(null);
    const [isRefreshing, setIsRefreshing] = useState(false);


    const handleRefresh = async () => {
        try {
            setIsRefreshing(true);

            if (dashboardData?.refresh) {
                await dashboardData.refresh().catch(console.error);
            }

            const allTickets = await ticketService.getAllTickets();
            const updatedTicket = allTickets.find(t => t.id === ticket.id);
            if (updatedTicket) {
                if (updatedTicket.replies) {
                    setReplies(updatedTicket.replies);
                }
                if (updatedTicket.status) {
                    setTicketStatus(updatedTicket.status);
                }
                toast.success('Conversation refreshed');
            } else {
                toast.error('Ticket not found');
            }
        } catch (error: any) {
            console.error('Failed to refresh ticket:', error);
            toast.error('Failed to refresh conversation');
        } finally {
            setTimeout(() => {
                setIsRefreshing(false);
            }, 800);
        }
    };

    const [showDeleteModal, setShowDeleteModal] = useState(false);
    const [isDeleting, setIsDeleting] = useState(false);

    const handleDeleteTicket = async () => {
        try {
            setIsDeleting(true);
            await ticketService.deleteTicket(ticket.id);
            toast.success(`Ticket ${ticket.ticketId} deleted successfully`);
            if (dashboardData?.refresh) {
                dashboardData.refresh().catch(console.error);
            }
            setShowDeleteModal(false);
            onBack();
        } catch (err: any) {
            toast.error(err.message || 'Failed to delete ticket');
        } finally {
            setIsDeleting(false);
        }
    };

    const [showCircuitModal, setShowCircuitModal] = useState(false);
    const [selectedCircuit, setSelectedCircuit] = useState(() => {
        return localStorage.getItem(`confirmed_circuit_id_${ticket.id}`) || ticket.circuitId || '';
    });
    const [selectedPriority, setSelectedPriority] = useState(() => {
        return localStorage.getItem(`confirmed_priority_${ticket.id}`) || ticket.priority || '';
    });
    const [openDropdown, setOpenDropdown] = useState<'circuit' | 'priority' | null>(null);
    const [replyText, setReplyText] = useState('');
    const [replyHtml, setReplyHtml] = useState('');
    const [showEmailModal, setShowEmailModal] = useState(false);
    const [replies, setReplies] = useState<Reply[]>([]);
    const [attachments, setAttachments] = useState<File[]>([]);

    const fileInputRef = useRef<HTMLInputElement>(null);
    const [showCc, setShowCc] = useState(false);
    const [isSending, setIsSending] = useState(false);
    const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);
    const [globalTimeZone, setGlobalTimeZone] = useState('UTC');

    // Signature state
    const { user } = useAuth();
    const [signatures, setSignatures] = useState<Signature[]>([]);
    const [activeSignatureId, setActiveSignatureId] = useState<string | null>(null);
    const [signatureHtml, setSignatureHtml] = useState<string>(''); // Raw HTML — never stripped
    const [showSigDropdown, setShowSigDropdown] = useState(false);
    const [showSignatureModal, setShowSignatureModal] = useState(false);

    // Dynamic Circuit Options
    const [dynamicCircuitOptions, setDynamicCircuitOptions] = useState<string[]>([]);

    // Single Source of Truth (SSOT) Thread Matcher
    const isReplyForTab = (reply: any, tab: string, circuit: any): boolean => {
        if (!reply) return false;
        if (tab === 'client') {
            return reply.category === 'client' || (!reply.category && reply.type !== 'vendor');
        }
        if (tab === 'vendor') {
            return reply.category === 'vendor' || reply.category?.startsWith('vendor_') || reply.type === 'vendor';
        }
        if (tab.startsWith('vendor_')) {
            if (reply.category === tab) return true;
            if (reply.category === 'vendor') {
                const currentVendorId = tab.replace('vendor_', '');
                const currentVc = circuit?.vendorCircuits?.find((vc: any) => vc.vendorId === currentVendorId);
                const vendorEmails = (currentVc?.vendor?.emails || []).map((e: string) => e.toLowerCase().trim());
                const vendorName = currentVc?.vendor?.name?.toLowerCase().trim();
                const participants = [
                    ...(reply.to || []),
                    ...(reply.cc || []),
                    reply.author || ''
                ].map((t: string) => t.toLowerCase().trim());

                if (reply.type === 'agent') {
                    const replyTos = [
                        ...(reply.to || []),
                        ...(reply.cc || [])
                    ].map((t: string) => t.toLowerCase().trim());

                    if (vendorEmails.length > 0 && replyTos.some((t: string) => vendorEmails.includes(t))) {
                        return true;
                    }

                    // If it matches another vendor on this circuit, it must NOT show in this vendor's tab!
                    if (circuit?.vendorCircuits && circuit.vendorCircuits.length > 1) {
                        const matchesOtherVendor = circuit.vendorCircuits.some((vc: any) => {
                            if (vc.vendorId === currentVendorId) return false;
                            const otherEmails = (vc.vendor?.emails || []).map((e: string) => e.toLowerCase().trim());
                            return replyTos.some((t: string) => otherEmails.includes(t));
                        });
                        if (matchesOtherVendor) return false;
                    }

                    return circuit?.vendorCircuits?.length === 1;
                }

                if (reply.type === 'vendor') {
                    const matchesEmail = vendorEmails.some((e: string) => participants.some((p: string) => p.includes(e)));
                    const matchesAuthor = vendorName && (reply.author?.toLowerCase().includes(vendorName) || participants.some((p: string) => p.includes(vendorName)));
                    if (matchesEmail || matchesAuthor) return true;
                    if (circuit?.vendorCircuits?.length === 1) return true;
                }
            }
            return false;
        }
        return reply.category === tab;
    };

    const sanitizeSubjectLine = (subj: string): string => {
        if (!subj) return '';
        const rawNum = (ticket.ticketId || '').replace(/^#?V?/i, '').trim();
        const escapedNum = rawNum.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const escapedId = (ticket.ticketId || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        let s = subj
            .replace(/\|\s*me\s*reply\s*\|/gi, '||')
            .replace(/\s+/g, ' ')
            .trim();
        if (escapedNum) {
            // Normalize variant vendor tags with spaces or missing '#' e.g. "[1160 V]" or "[#1160 V]" -> "[#1160-V]"
            s = s.replace(new RegExp(`\\[#?V?${escapedNum}[\\s-]+V\\]`, 'gi'), `[${ticket.ticketId}-V]`);
        }
        if (escapedId) {
            // Collapse duplicate EdgeStone ticket tags e.g. "[#1157-V] [#1157-V]" or "[#1082-V] RE：[#1082-V]"
            s = s.replace(new RegExp(`(\\[${escapedId}(?:-V)?\\])(?:\\s*(?:(?:re|fwd|fw|回复|答复|转发)[：:\\s]+)*\\s*\\[${escapedId}(?:-V)?\\])+`, 'gi'), '$1');
            // Strip redundant Re:/RE： immediately after EdgeStone ticket tag e.g. "[#1082-V] RE：Link..." -> "[#1082-V] Link..."
            s = s.replace(new RegExp(`(\\[${escapedId}(?:-V)?\\]\\s*)(?:(?:re|fwd|fw|回复|答复|转发)[：:\\s]+)+`, 'gi'), '$1');
        }
        return s.replace(/^(?:(?:re|fwd|fw|回复|答复|转发)[：:\s]+)+/gi, 'Re: ').trim();
    };

    const getCleanSubject = (subj: string): string => {
        if (!subj) return '';
        let clean = sanitizeSubjectLine(subj);
        // Strip leading Re:/RE：/Fwd: prefixes
        clean = clean.replace(/^(?:(?:re|fwd|fw|回复|答复|转发)[：:\s]+)+/gi, '').trim();
        // Only strip EdgeStone's own [#1234] / [#V1234] / [#1234-V] / [1234 V] tag (NEVER strip vendor tags like [M00000-1547]!)
        clean = clean.replace(/^(?:\[#?(?:V?\d+|TEST-[A-Za-z0-9_-]+)(?:[-\s]+V)?\]\s*(?:(?:re|fwd|fw|回复|答复|转发)[：:\s]+)*)+/gi, '').trim();
        return clean;
    };

    // Helper to calculate the immutable locked subject line for mid-conversation replies
    const getLockedSubject = (tab: string = activeTab): string => {
        const isMaintenanceTicket = Boolean(ticket.isMaintenance || ticket.status?.toLowerCase() === 'maintenance');
        const isVendorTicket = Boolean(ticket.ticketType === 'Vendor' || ticket.ticketId?.toUpperCase().startsWith('#V'));

        if (tab.startsWith('vendor')) {
            const isSpecificVendor = tab.startsWith('vendor_');
            const vendorReplies = replies.filter(r => r && (isSpecificVendor ? r.category === tab : (r.category === tab || r.category === 'vendor' || r.category?.startsWith('vendor_') || r.type === 'vendor')));

            // Resolve supplierCircuitId vs confidential customerCircuitId
            let supplierId: string | null = null;
            if (isSpecificVendor && ticketCircuit?.vendorCircuits) {
                const currentVendorId = tab.replace('vendor_', '');
                const vc = ticketCircuit.vendorCircuits.find((v: any) => v.vendorId === currentVendorId);
                if (vc && vc.supplierCircuitId) supplierId = vc.supplierCircuitId;
            }
            if (!supplierId) {
                supplierId = ticketCircuit?.supplierCircuitId || null;
            }
            const customerId = ticketCircuit?.customerCircuitId || (!isVendorTicket ? ticket.circuitId : null);
            const leaksCustomerCircuit = (candSub?: string): boolean => {
                if (!candSub || isMaintenanceTicket || isVendorTicket || !customerId) return false;
                if (supplierId && customerId.trim().toLowerCase() === supplierId.trim().toLowerCase()) return false;
                return candSub.toLowerCase().includes(customerId.trim().toLowerCase());
            };

            // 1. Check if any vendor reply (or agent reply in this vendor tab) has a valid subject that does NOT leak customerCircuitId
            const latestVendorReplyWithSubject = [...vendorReplies]
                .reverse()
                .find(r => r.subject && r.subject.trim() && r.subject !== 'null' && !leaksCustomerCircuit(r.subject) && (r.type === 'vendor' || r.author?.toLowerCase().includes('vendor') || r.author?.toLowerCase().includes('aerovendor')))
                || [...vendorReplies]
                    .reverse()
                    .find(r => r.subject && r.subject.trim() && r.subject !== 'null' && !leaksCustomerCircuit(r.subject));

            // 2. Determine vendor-provided subject (Vendor-provided subject is PRIMARY for maintenance & vendor tickets)
            let vendorProvidedSubject = '';
            if (latestVendorReplyWithSubject?.subject) {
                vendorProvidedSubject = latestVendorReplyWithSubject.subject;
            } else if (isMaintenanceTicket || isVendorTicket) {
                vendorProvidedSubject = ticket.header;
            }

            // 3. If vendor provided a subject (primary for maintenance & vendor communication), preserve its thread topic for Outlook
            if (vendorProvidedSubject) {
                const sanitizedVendorSub = sanitizeSubjectLine(vendorProvidedSubject);
                // If vendor's subject already includes our [#TicketId-V] tag (e.g. "RE: [M00000-1547][#1157-V] Issue regarding..."),
                // keep the vendor's exact tag order (including [M00000-1547]) and NEVER prepend a duplicate [#1157-V]!
                if (sanitizedVendorSub.toLowerCase().includes(ticket.ticketId.toLowerCase())) {
                    const withoutLeadingRe = sanitizedVendorSub.replace(/^(?:(?:re|fwd|fw|回复|答复|转发)[：:\s]+)+/gi, '').trim();
                    return `Re: ${withoutLeadingRe}`;
                }
                const cleanSubject = getCleanSubject(sanitizedVendorSub) || sanitizedVendorSub;
                return `Re: [${ticket.ticketId}-V] ${cleanSubject}`;
            }

            // 4. If a valid localSub exists in localStorage from this conversation (and does not leak customer circuit ID), sanitize and use it
            const rawLocalSub = localStorage.getItem(`vendor_subject_${ticket.id}_${tab}`);
            if (rawLocalSub && rawLocalSub.includes(ticket.ticketId) && !leaksCustomerCircuit(rawLocalSub)) {
                const cleanedLocal = sanitizeSubjectLine(rawLocalSub);
                localStorage.setItem(`vendor_subject_${ticket.id}_${tab}`, cleanedLocal);
                return cleanedLocal;
            }

            // 5. Fallback for client-originated tickets where vendor has never emailed (initial outreach to vendor):
            // NEVER fall back to ticket.header or customerId on a client-originated ticket!
            const safeSupplierId = supplierId || (isVendorTicket || isMaintenanceTicket ? (confirmedCircuit || ticket.circuitId) : null);
            if (safeSupplierId) {
                return `Re: [${ticket.ticketId}-V] Issue regarding Circuit ${safeSupplierId}`;
            }
            if (isVendorTicket || isMaintenanceTicket) {
                return `Re: [${ticket.ticketId}-V] ${getCleanSubject(ticket.header) || ticket.header}`;
            }
            return `Re: [${ticket.ticketId}-V] Issue regarding Vendor Circuit`;
        }

        // ── CLIENT TAB SUBJECT (BIDIRECTIONAL RULE 1 P1 CONFIDENTIALITY) ──
        // Collect all vendor supplier circuit IDs / PO numbers / vendor docket IDs that must NEVER appear on a Client subject
        const customerCircuitId = (ticketCircuit?.customerCircuitId || '').trim();
        const customerCircuitLower = customerCircuitId.toLowerCase();

        const sensitiveVendorTokens = new Set<string>();
        const addVendorToken = (val?: string | null) => {
            const raw = (val || '').trim();
            if (!raw) return;
            const candidates = [raw, ...raw.split(/[\s/|(),;]+/)];
            for (const part of candidates) {
                const trimmed = part.trim();
                if (trimmed.length < 4) continue;
                const lower = trimmed.toLowerCase();
                if (customerCircuitLower && (lower === customerCircuitLower || customerCircuitLower.includes(lower))) continue;
                if (/^(?:circuit|temp|original|link|port|vlan|main|backup|primary|secondary|service|update|issue)$/i.test(trimmed)) continue;
                if (!isVendorTicket && ticket.header && ticket.header.toLowerCase().includes(lower)) continue;
                sensitiveVendorTokens.add(trimmed);
            }
        };

        addVendorToken(ticketCircuit?.supplierCircuitId);
        addVendorToken(ticketCircuit?.supplierPoNumber);
        if (Array.isArray(ticketCircuit?.vendorCircuits)) {
            ticketCircuit.vendorCircuits.forEach((vc: any) => {
                addVendorToken(vc?.supplierCircuitId);
                addVendorToken(vc?.supplierPoNumber);
            });
        }
        if (isVendorTicket && ticket.header) {
            const vendorDockets = ticket.header.match(/\b(?:Neutrality\.One\s*#\d{4,}|EN_IM_\d+_\d+|CU#\d{4,}|INC\d{5,}|\[M\d{4,}-\d+\]|(?:TT|Docket|Case|SR)\s*#?[:\s-]*\d{5,}[A-Za-z0-9_-]*)\b/gi) || [];
            vendorDockets.forEach(d => addVendorToken(d));
        }

        const containsToken = (haystack: string, needle: string): boolean => {
            const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            return new RegExp(`(?:^|[^a-zA-Z0-9])${escaped}(?:$|[^a-zA-Z0-9])`, 'i').test(haystack);
        };

        const leaksVendorData = (candSub?: string): boolean => {
            if (!candSub || !candSub.trim()) return false;
            // Block any EdgeStone vendor thread tag like [#1228-V] / [#V1228-V]
            if (/\[#?V?\d+[-\s]+V\]/i.test(candSub)) return true;
            for (const tok of sensitiveVendorTokens) {
                if (containsToken(candSub, tok)) return true;
            }
            if (isVendorTicket) {
                const cleanVendorHeader = getCleanSubject(ticket.header);
                if (cleanVendorHeader && cleanVendorHeader.length > 6 && candSub.toLowerCase().includes(cleanVendorHeader.toLowerCase())) {
                    return true;
                }
                const clientNameLower = (ticket.client?.name || ticketCircuit?.client?.name || '').trim().toLowerCase();
                const vendorNames = [
                    ticket.vendor?.name,
                    ticketCircuit?.vendor?.name,
                    ...(Array.isArray(ticketCircuit?.vendorCircuits) ? ticketCircuit.vendorCircuits.map((vc: any) => vc?.vendor?.name) : [])
                ].filter((n): n is string => Boolean(n && n.trim().length >= 4 && n.trim().toLowerCase() !== clientNameLower));
                if (vendorNames.some(vn => containsToken(candSub, vn.trim()))) {
                    return true;
                }
            }
            return false;
        };

        if (isVendorTicket) {
            // 1. Check if this ticket already has a CLEAN Client-tab reply subject (auto-healing any historical leaked subject)
            const clientReplies = replies.filter(r => r && r.type !== 'vendor' && (!r.category || r.category === 'client' || r.type === 'client'));
            const latestCleanClientReply = [...clientReplies]
                .reverse()
                .find(r => r.subject && r.subject.trim() && r.subject !== 'null' && !leaksVendorData(r.subject));

            if (latestCleanClientReply?.subject) {
                const sanitized = sanitizeSubjectLine(latestCleanClientReply.subject);
                const withoutRe = sanitized.replace(/^(?:(?:re|fwd|fw|回复|答复|转发)[：:\s]+)+/gi, '').trim();
                return `Re: ${withoutRe}`;
            }

            // 2. Resolve customer-facing Circuit ID safely (NEVER fall back to supplierCircuitId or vendor ticket.header!)
            let safeCustomerId = customerCircuitId;
            if (!safeCustomerId) {
                const rawCkt = (confirmedCircuit || ticket.circuitId || '').trim();
                const isSupplierOrHeaderCkt = !rawCkt ||
                    Array.from(sensitiveVendorTokens).some(tok => tok.toLowerCase() === rawCkt.toLowerCase()) ||
                    (ticket.header ? containsToken(ticket.header, rawCkt) : false);
                if (!isSupplierOrHeaderCkt) {
                    safeCustomerId = rawCkt;
                }
            }

            if (isMaintenanceTicket) {
                return safeCustomerId
                    ? `[${ticket.ticketId}] Maintenance Notification regarding Circuit ${safeCustomerId}`
                    : `[${ticket.ticketId}] Maintenance Notification`;
            }
            return safeCustomerId
                ? `[${ticket.ticketId}] Service Update regarding Circuit ${safeCustomerId}`
                : `[${ticket.ticketId}] Service Update`;
        }

        const cleanHeader = getCleanSubject(ticket.header) || sanitizeSubjectLine(ticket.header);
        return `Re: [${ticket.ticketId}] ${cleanHeader}`;
    };

    // Email Modal form states
    const [emailForm, setEmailForm] = useState({
        from: 'support@edgestone.in',
        to: (tabParam === 'vendor' || tabParam?.startsWith('vendor_') || ticket.ticketType === 'Vendor')
            ? []
            : (ticket.email ? [ticket.email] : []),
        cc: [] as string[],
        bcc: [] as string[],
        subject: ''
    });

    // Track recipients (TO, CC & BCC) per tab to completely isolate Client tab from Vendor tab
    const [tabRecipients, setTabRecipients] = useState<Record<string, { to: string[], cc: string[], bcc: string[], ccTouched?: boolean }>>({});
    const [vendorEmailsByTab, setVendorEmailsByTab] = useState<Record<string, string[]>>({});
    const [liveTicketCc, setLiveTicketCc] = useState<string[]>(() => Array.isArray(ticket.cc) ? ticket.cc : []);

    const PUBLIC_EMAIL_DOMAINS = useMemo(() => new Set([
        'gmail.com', 'googlemail.com', 'yahoo.com', 'outlook.com', 'hotmail.com',
        'live.com', 'icloud.com', 'edgestone.in', 'edgestone.sg'
    ]), []);

    // Dedicated set of true Client emails & corporate domains (strictly separated from Vendor emails)
    const clientEmailsSet = useMemo(() => {
        const set = new Set<string>();
        if (ticket.client?.emails) {
            ticket.client.emails.forEach((e: string) => e && set.add(e.toLowerCase().trim()));
        }
        if (ticket.ticketType !== 'Vendor' && !ticket.isMaintenance && ticket.email) {
            set.add(ticket.email.toLowerCase().trim());
        }
        return set;
    }, [ticket.client, ticket.ticketType, ticket.isMaintenance, ticket.email]);

    const clientDomainsSet = useMemo(() => {
        const set = new Set<string>();
        clientEmailsSet.forEach(e => {
            const dom = e.split('@')[1]?.trim();
            if (dom && !PUBLIC_EMAIL_DOMAINS.has(dom)) set.add(dom);
        });
        return set;
    }, [clientEmailsSet, PUBLIC_EMAIL_DOMAINS]);

    const isClientAddress = useCallback((email?: string): boolean => {
        if (!email) return false;
        const clean = email.toLowerCase().trim();
        if (clientEmailsSet.has(clean)) return true;
        const dom = clean.split('@')[1]?.trim();
        return Boolean(dom && !PUBLIC_EMAIL_DOMAINS.has(dom) && clientDomainsSet.has(dom));
    }, [clientEmailsSet, clientDomainsSet, PUBLIC_EMAIL_DOMAINS]);

    // Assigned upstream vendor emails & domains for THIS ticket/circuit (excluding this ticket's own client domain so dual-role carriers work seamlessly)
    const assignedVendorEmailsSet = useMemo(() => {
        const set = new Set<string>();
        const addAll = (list?: string[]) => {
            if (!Array.isArray(list)) return;
            list.forEach(e => {
                const clean = (e || '').toLowerCase().trim();
                if (clean && !isClientAddress(clean)) set.add(clean);
            });
        };
        addAll(ticket.vendor?.emails);
        addAll(ticketCircuit?.vendor?.emails);
        if (Array.isArray(ticketCircuit?.vendorCircuits)) {
            ticketCircuit.vendorCircuits.forEach((vc: any) => addAll(vc?.vendor?.emails));
        }
        Object.values(vendorEmailsByTab).forEach(list => addAll(list));
        return set;
    }, [ticket.vendor, ticketCircuit, vendorEmailsByTab, isClientAddress]);

    const assignedVendorDomainsSet = useMemo(() => {
        const set = new Set<string>();
        assignedVendorEmailsSet.forEach(e => {
            const dom = e.split('@')[1]?.trim();
            if (dom && !PUBLIC_EMAIL_DOMAINS.has(dom) && !clientDomainsSet.has(dom)) {
                set.add(dom);
            }
        });
        return set;
    }, [assignedVendorEmailsSet, PUBLIC_EMAIL_DOMAINS, clientDomainsSet]);

    const isAssignedVendorAddress = useCallback((email?: string): boolean => {
        if (!email) return false;
        const clean = email.toLowerCase().trim();
        if (isClientAddress(clean)) return false; // Ticket's own client is NEVER blocked on the Client tab (dual-role safe)
        if (assignedVendorEmailsSet.has(clean)) return true;
        const dom = clean.split('@')[1]?.trim();
        return Boolean(dom && !PUBLIC_EMAIL_DOMAINS.has(dom) && assignedVendorDomainsSet.has(dom));
    }, [isClientAddress, assignedVendorEmailsSet, assignedVendorDomainsSet, PUBLIC_EMAIL_DOMAINS]);

    // Single source of truth for default CCs per tab with strict Client/Vendor confidentiality isolation
    const getDefaultCcsForTab = useCallback((tab: string, currentTo: string[] = [], sourceReply?: Reply): string[] => {
        const ownMailbox = 'support@edgestone.in';
        const toLowerSet = new Set((currentTo || []).map(e => (e || '').toLowerCase().trim()).filter(Boolean));
        const deduped = new Map<string, string>(); // lower -> display

        const tryAdd = (raw: string, allowFn: (lower: string) => boolean) => {
            const trimmed = (raw || '').trim();
            if (!trimmed) return;
            const lower = trimmed.toLowerCase();
            if (lower === ownMailbox || toLowerSet.has(lower) || deduped.has(lower)) return;
            if (!allowFn(lower)) return;
            deduped.set(lower, trimmed);
        };

        if (tab === 'client') {
            const allowClientCc = (lower: string) => !isAssignedVendorAddress(lower);

            // 1. Prefer CCs from the specific clicked client reply (if any), else the latest incoming client reply
            const targetClientReply = (sourceReply && (sourceReply.category === 'client' || (!sourceReply.category && sourceReply.type !== 'vendor')))
                ? sourceReply
                : ([...(replies || [])].reverse().find(r => r.type === 'client' && (r.category === 'client' || !r.category))
                    || [...(replies || [])].reverse().find(r => r.category === 'client' || (!r.category && r.type !== 'vendor')));

            if (targetClientReply) {
                if (Array.isArray(targetClientReply.cc)) {
                    targetClientReply.cc.forEach(e => tryAdd(e, allowClientCc));
                }
                if (targetClientReply.type === 'client' && Array.isArray(targetClientReply.to)) {
                    targetClientReply.to.forEach(e => tryAdd(e, allowClientCc));
                }
            }

            // 2. Merge persisted ticket.cc (live-synced) so no active client-side stakeholder is dropped.
            // On Vendor-originated (#V) tickets, ticket.cc initially came from the Vendor's root email,
            // so only pull entries that positively belong to this ticket's Client (or internal EdgeStone staff).
            const isVendorOriginated = Boolean(ticket.ticketType === 'Vendor' || ticket.ticketId?.toUpperCase().startsWith('#V'));
            const baseTicketCcs = liveTicketCc.length > 0 ? liveTicketCc : (Array.isArray(ticket.cc) ? ticket.cc : []);
            baseTicketCcs.forEach(e => tryAdd(e, (lower) => {
                if (!allowClientCc(lower)) return false;
                if (isVendorOriginated) {
                    return isClientAddress(lower) || lower.endsWith('@edgestone.in') || lower.endsWith('@edgestone.sg');
                }
                return true;
            }));

            return Array.from(deduped.values());
        }

        if (tab.startsWith('vendor')) {
            const isSpecificVendor = tab.startsWith('vendor_');
            const specificVendorId = isSpecificVendor ? tab.replace('vendor_', '') : null;

            // Collect other vendors' emails & domains on multi-vendor circuits for strict multi-vendor isolation
            const otherVendorEmails = new Set<string>();
            const otherVendorDomains = new Set<string>();
            if (ticketCircuit?.isMultiVendor && Array.isArray(ticketCircuit?.vendorCircuits)) {
                ticketCircuit.vendorCircuits.forEach((vc: any) => {
                    if (vc.vendorId !== specificVendorId && Array.isArray(vc.vendor?.emails)) {
                        vc.vendor.emails.forEach((e: string) => {
                            const clean = (e || '').toLowerCase().trim();
                            if (!clean) return;
                            otherVendorEmails.add(clean);
                            const dom = clean.split('@')[1]?.trim();
                            if (dom && !PUBLIC_EMAIL_DOMAINS.has(dom)) otherVendorDomains.add(dom);
                        });
                    }
                });
            }

            // RULE 1 (P1): Strictly block ALL client emails/domains and other vendors from Vendor CCs
            const allowVendorCc = (lower: string) => {
                if (isClientAddress(lower)) return false;
                if (otherVendorEmails.has(lower)) return false;
                const dom = lower.split('@')[1]?.trim();
                if (dom && otherVendorDomains.has(dom)) return false;
                return true;
            };

            const isTabVendorReply = (r: Reply) =>
                isSpecificVendor
                    ? r.category === tab
                    : (r.category === 'vendor' || (!r.category && r.type === 'vendor'));

            const targetVendorReply = (sourceReply && isTabVendorReply(sourceReply))
                ? sourceReply
                : [...(replies || [])].reverse().find(r => isTabVendorReply(r));

            if (targetVendorReply && Array.isArray(targetVendorReply.cc)) {
                targetVendorReply.cc.forEach(e => tryAdd(e, allowVendorCc));
            }

            return Array.from(deduped.values());
        }

        return [];
    }, [replies, liveTicketCc, ticket.cc, ticketCircuit, isAssignedVendorAddress, isClientAddress, PUBLIC_EMAIL_DOMAINS]);

    const openReplyModal = useCallback((sourceReply?: Reply) => {
        const tabState = tabRecipients[activeTab];
        const currentTo = emailForm.to;
        const nextCc = (sourceReply || !tabState?.ccTouched)
            ? getDefaultCcsForTab(activeTab, currentTo, sourceReply)
            : (tabState.cc || []);

        setEmailForm(prev => ({
            ...prev,
            cc: nextCc,
            subject: getLockedSubject(activeTab)
        }));
        if (nextCc.length > 0 || emailForm.bcc.length > 0) {
            setShowCc(true);
        }
        setShowEmailModal(true);
    }, [activeTab, tabRecipients, emailForm.to, emailForm.bcc.length, getDefaultCcsForTab]);

    // Reset emailForm whenever the ticket changes so stale data from a previous ticket don't bleed in
    useEffect(() => {
        setTabRecipients({});
        setVendorEmailsByTab({});
        setLiveTicketCc(Array.isArray(ticket.cc) ? ticket.cc : []);
        const initialVendorEmails = (ticket.vendor?.emails || (ticket.ticketType === 'Vendor' && ticket.email ? [ticket.email] : []))
            .filter((e: string) => !isClientAddress(e));
        const initialTo = (activeTab === 'vendor' || activeTab.startsWith('vendor_'))
            ? initialVendorEmails
            : (ticket.ticketType === 'Vendor' ? (ticket.client?.emails?.[0] ? [ticket.client.emails[0]] : []) : (ticket.email ? [ticket.email] : []));
        setEmailForm({
            from: 'support@edgestone.in',
            to: initialTo,
            cc: [],
            bcc: [],
            subject: getLockedSubject(activeTab)
        });
        setShowCc(false);
    }, [ticket.id]);

    const [confirmedCircuit, setConfirmedCircuit] = useState(() => {
        return localStorage.getItem(`confirmed_circuit_id_${ticket.id}`) || ticket.circuitId || '';
    });

    // Automatically load circuit data into ticketCircuit
    useEffect(() => {
        let isMounted = true;
        const loadCircuit = async () => {
            const cktId = confirmedCircuit || ticket.circuitId;
            if (!cktId) return;
            try {
                const circuits = await circuitService.getAllCircuits();
                const found = circuits.find((c: any) => 
                    c.id === cktId || 
                    c.customerCircuitId?.toLowerCase() === cktId.toLowerCase() || 
                    c.supplierCircuitId?.toLowerCase() === cktId.toLowerCase() ||
                    (Array.isArray(c.vendorCircuits) && c.vendorCircuits.some((vc: any) => vc.supplierCircuitId?.toLowerCase() === cktId.toLowerCase()))
                );
                if (found && isMounted) {
                    setTicketCircuit(found);
                }
            } catch (e) {
                console.error('Failed to load circuit for ticket:', e);
            }
        };
        loadCircuit();
        return () => { isMounted = false; };
    }, [confirmedCircuit, ticket.circuitId]);

    // Automatically resolve and set vendor emails when communicating on vendor tabs
    useEffect(() => {
        if (!activeTab.startsWith('vendor')) return;
        const vId = activeTab.replace('vendor_', '');
        const effectiveVendorId = vId !== 'vendor' ? vId : undefined;
        let isMounted = true;
        ticketService.getVendorEmails(ticket.id, effectiveVendorId).then(emails => {
            if (!isMounted) return;
            if (emails && emails.length > 0) {
                const filtered = emails.filter(e => !clientEmailsSet.has(e.toLowerCase().trim()));
                if (filtered.length > 0) {
                    setVendorEmailsByTab(prev => ({ ...prev, [activeTab]: filtered }));
                    setEmailForm(prev => {
                        if (prev.to.length === 0) {
                            return { ...prev, to: filtered };
                        }
                        return prev;
                    });
                }
            }
        }).catch(console.error);
        return () => { isMounted = false; };
    }, [ticket.id, activeTab, clientEmailsSet]);

    // Dedicated memoized vendor emails for the current active tab (strictly excluding client emails)
    const currentVendorEmails = useMemo(() => {
        if (!activeTab.startsWith('vendor')) return [];
        if (vendorEmailsByTab[activeTab] && vendorEmailsByTab[activeTab].length > 0) {
            const filtered = vendorEmailsByTab[activeTab].filter(e => !clientEmailsSet.has(e.toLowerCase().trim()));
            if (filtered.length > 0) return filtered;
        }
        if (tabRecipients[activeTab]?.to && tabRecipients[activeTab].to.length > 0) {
            const filtered = tabRecipients[activeTab].to.filter(e => !clientEmailsSet.has(e.toLowerCase().trim()));
            if (filtered.length > 0) return filtered;
        }
        if (ticket.vendor?.emails && ticket.vendor.emails.length > 0) {
            const filtered = ticket.vendor.emails.filter((e: string) => !clientEmailsSet.has(e.toLowerCase().trim()));
            if (filtered.length > 0) return filtered;
        }
        if (ticketCircuit?.vendor?.emails && ticketCircuit.vendor.emails.length > 0) {
            const filtered = ticketCircuit.vendor.emails.filter((e: string) => !clientEmailsSet.has(e.toLowerCase().trim()));
            if (filtered.length > 0) return filtered;
        }
        if (ticketCircuit?.vendorCircuits && ticketCircuit.vendorCircuits.length > 0) {
            const currentVendorId = activeTab.replace('vendor_', '');
            const matchedVc = ticketCircuit.vendorCircuits.find((vc: any) => vc.vendorId === currentVendorId);
            if (matchedVc?.vendor?.emails) {
                const filtered = matchedVc.vendor.emails.filter((e: string) => !clientEmailsSet.has(e.toLowerCase().trim()));
                if (filtered.length > 0) return filtered;
            }
        }
        if (ticket.ticketType === 'Vendor' && ticket.email && !clientEmailsSet.has(ticket.email.toLowerCase().trim())) {
            return [ticket.email];
        }
        return [];
    }, [activeTab, vendorEmailsByTab, tabRecipients, clientEmailsSet, ticket.vendor, ticketCircuit, ticket.ticketType, ticket.email]);

    // Guaranteed safe display vendor email for thread card
    const displayVendorEmail = useMemo(() => {
        if (currentVendorEmails.length > 0) return currentVendorEmails[0];
        const nonClientEmail = emailForm.to.find(e => !clientEmailsSet.has(e.toLowerCase().trim()));
        if (activeTab.startsWith('vendor') && nonClientEmail) return nonClientEmail;
        if (ticket.vendor?.emails && ticket.vendor.emails.length > 0) return ticket.vendor.emails[0];
        if (ticket.ticketType === 'Vendor' && ticket.email && !clientEmailsSet.has(ticket.email.toLowerCase().trim())) {
            return ticket.email;
        }
        return 'vendor@example.com';
    }, [currentVendorEmails, emailForm.to, activeTab, clientEmailsSet, ticket.vendor, ticket.ticketType, ticket.email]);

    // Guaranteed safe vendor emails for sidebar profile
    const sidebarVendorEmail = useMemo(() => {
        if (currentVendorEmails.length > 0) return currentVendorEmails.join(', ');
        if (activeTab.startsWith('vendor')) {
            const nonClientEmails = emailForm.to.filter(e => !clientEmailsSet.has(e.toLowerCase().trim()));
            if (nonClientEmails.length > 0) return nonClientEmails.join(', ');
            if (ticket.vendor?.emails && ticket.vendor.emails.length > 0) return ticket.vendor.emails.join(', ');
            if (ticket.ticketType === 'Vendor' && ticket.email && !clientEmailsSet.has(ticket.email.toLowerCase().trim())) {
                return ticket.email;
            }
        }
        return '';
    }, [currentVendorEmails, emailForm.to, activeTab, clientEmailsSet, ticket.vendor, ticket.ticketType, ticket.email]);

    // Centralized instant tab switcher that synchronizes email recipients synchronously
    const switchTab = useCallback((newTab: string) => {
        if (newTab === activeTab) return;

        // 1. Snapshot the current tab's active recipients before switching (preserving ccTouched state)
        setTabRecipients(prev => ({
            ...prev,
            [activeTab]: {
                to: emailForm.to,
                cc: emailForm.cc,
                bcc: emailForm.bcc,
                ccTouched: Boolean(prev[activeTab]?.ccTouched)
            }
        }));

        // 2. Determine target recipients for the new tab immediately
        let targetTo: string[] = [];
        let targetCc: string[] = [];
        let targetBcc: string[] = [];

        if (newTab === 'client') {
            const allVendorEmails = new Set(Object.values(vendorEmailsByTab).flat().map(e => e.toLowerCase()));
            if (tabRecipients['client']?.to && tabRecipients['client'].to.length > 0) {
                targetTo = tabRecipients['client'].to.filter(e => !allVendorEmails.has(e.toLowerCase()) || isClientAddress(e));
            }
            if (targetTo.length === 0) {
                if (ticket.ticketType === 'Vendor') {
                    if (ticket.client?.emails?.length) {
                        targetTo = [ticket.client.emails[0]];
                    } else if (ticketCircuit?.client?.emails?.length) {
                        targetTo = [ticketCircuit.client.emails[0]];
                    } else {
                        targetTo = [];
                    }
                } else {
                    targetTo = ticket.email ? [ticket.email] : [];
                }
            }
            if (tabRecipients['client']?.ccTouched) {
                targetCc = tabRecipients['client'].cc || [];
                targetBcc = tabRecipients['client'].bcc || [];
            } else {
                targetCc = getDefaultCcsForTab('client', targetTo);
                targetBcc = tabRecipients['client']?.bcc || [];
            }
        } else if (newTab.startsWith('vendor')) {
            if (tabRecipients[newTab]?.to && tabRecipients[newTab].to.length > 0) {
                targetTo = tabRecipients[newTab].to.filter(e => !isClientAddress(e));
            } else if (vendorEmailsByTab[newTab]?.length) {
                targetTo = vendorEmailsByTab[newTab].filter(e => !isClientAddress(e));
            } else if (ticket.vendor?.emails && ticket.vendor.emails.length > 0) {
                targetTo = ticket.vendor.emails.filter((e: string) => !isClientAddress(e));
            } else if (ticketCircuit?.vendor?.emails && ticketCircuit.vendor.emails.length > 0) {
                targetTo = ticketCircuit.vendor.emails.filter((e: string) => !isClientAddress(e));
            } else if (ticketCircuit?.vendorCircuits && ticketCircuit.vendorCircuits.length > 0) {
                const currentVendorId = newTab.replace('vendor_', '');
                const matchedVc = ticketCircuit.vendorCircuits.find((vc: any) => vc.vendorId === currentVendorId);
                if (matchedVc?.vendor?.emails) {
                    targetTo = matchedVc.vendor.emails.filter((e: string) => !isClientAddress(e));
                } else if (ticketCircuit.vendorCircuits[0].vendor?.emails) {
                    targetTo = ticketCircuit.vendorCircuits[0].vendor.emails.filter((e: string) => !isClientAddress(e));
                }
            } else if (ticket.ticketType === 'Vendor' && ticket.email && !isClientAddress(ticket.email)) {
                targetTo = [ticket.email];
            } else {
                targetTo = [];
            }
            if (tabRecipients[newTab]?.ccTouched) {
                targetCc = (tabRecipients[newTab].cc || []).filter(e => !isClientAddress(e));
                targetBcc = (tabRecipients[newTab].bcc || []).filter(e => !isClientAddress(e));
            } else {
                targetCc = getDefaultCcsForTab(newTab, targetTo);
                targetBcc = [];
            }
        }

        // 3. Immediately set emailForm so there is ZERO persistence of the previous tab's email
        setEmailForm({
            from: 'support@edgestone.in',
            to: targetTo,
            cc: targetCc,
            bcc: targetBcc,
            subject: getLockedSubject(newTab)
        });

        if (targetCc.length > 0 || targetBcc.length > 0) {
            setShowCc(true);
        }

        // 4. Update the activeTab state
        startTransition(() => {
            setActiveTab(newTab);
        });
    }, [activeTab, emailForm.to, emailForm.cc, emailForm.bcc, tabRecipients, ticket, ticketCircuit, vendorEmailsByTab, clientEmailsSet, getDefaultCcsForTab, isClientAddress]);

    useEffect(() => {
        const tab = searchParams.get('tab');
        if (tab && tab !== activeTab && (tab === 'vendor' || tab.startsWith('vendor_') || tab === 'client')) {
            switchTab(tab);
        }
    }, [searchParams, activeTab, switchTab]);

    useEffect(() => {
        circuitService.getAllCircuits().then(circuits => {
            const cktCandidates = [confirmedCircuit, ticket.circuitId, ticket.header]
                .filter((v): v is string => Boolean(v && v.trim()))
                .map(v => v.trim().toLowerCase());
            const matchedCircuit = circuits.find(c =>
                cktCandidates.some(cand =>
                    c.id?.toLowerCase() === cand ||
                    c.customerCircuitId?.toLowerCase() === cand ||
                    c.supplierCircuitId?.toLowerCase() === cand ||
                    (Array.isArray(c.vendorCircuits) && c.vendorCircuits.some((vc: any) => vc.supplierCircuitId?.toLowerCase() === cand))
                )
            );
            if (matchedCircuit) {
                setTicketCircuit(matchedCircuit);
                const firstVc = matchedCircuit.vendorCircuits?.[0];
                if (matchedCircuit.isMultiVendor && firstVc?.vendorId) {
                    if (activeTab === 'vendor') {
                        switchTab(`vendor_${firstVc.vendorId}`);
                    }
                }
            }
        }).catch(console.error);
    }, [confirmedCircuit, ticket.header, ticket.circuitId]);

    useEffect(() => {
        const storedCircuit = localStorage.getItem(`confirmed_circuit_id_${ticket.id}`);
        if (storedCircuit) {
            setConfirmedCircuit(storedCircuit);
        } else if (ticket.circuitId) {
            setConfirmedCircuit(ticket.circuitId);
        } else {
            setConfirmedCircuit('');
        }
    }, [ticket.circuitId, ticket.id]);

    const [confirmedPriority, setConfirmedPriority] = useState(() => {
        return localStorage.getItem(`confirmed_priority_${ticket.id}`) || ticket.priority || '';
    });

    useEffect(() => {
        setConfirmedPriority(localStorage.getItem(`confirmed_priority_${ticket.id}`) || ticket.priority || '');
    }, [ticket.id, ticket.priority]);

    const [isUpdatingPriority, setIsUpdatingPriority] = useState(false);

    const [ticketStatus, setTicketStatus] = useState(() => {
        return ticket.status || localStorage.getItem(`ticket_status_${ticket.id}`) || 'Open';
    });

    useEffect(() => {
        setTicketStatus(ticket.status || localStorage.getItem(`ticket_status_${ticket.id}`) || 'Open');
    }, [ticket.id, ticket.status]);
    const [vendorName, setVendorName] = useState<string>(() => ticket.vendor?.name || '');
    const [closedAt, setClosedAt] = useState(() => {
        return localStorage.getItem(`ticket_closed_at_${ticket.id}`) || '';
    });

    useEffect(() => {
        if (ticketStatus.toLowerCase() === 'open') {
            setShowCircuitModal(true);
        } else {
            setShowCircuitModal(false);
        }
    }, [ticketStatus]);

    useEffect(() => {
        let isCancelled = false;
        const currentTab = activeTab;

        // Update toEmail when tab or ticket changes
        if (activeTab === 'client') {
            const isVendorOriginated = Boolean(ticket.ticketType === 'Vendor' || ticket.ticketId?.toUpperCase().startsWith('#V'));
            const safeClientFallbackTo = (!isVendorOriginated && ticket.email)
                ? [ticket.email]
                : (ticket.client?.emails && ticket.client.emails.length > 0 ? [ticket.client.emails[0]] : []);
            const lockedClientSubject = getLockedSubject('client');

            circuitService.getAllCircuits().then(circuits => {
                if (isCancelled) return;
                const cktCandidates = [confirmedCircuit, ticket.circuitId, ticket.header]
                    .filter((v): v is string => Boolean(v && v.trim()))
                    .map(v => v.trim().toLowerCase());
                const matchedCircuit = circuits.find(c =>
                    cktCandidates.some(cand =>
                        c.id?.toLowerCase() === cand ||
                        c.customerCircuitId?.toLowerCase() === cand ||
                        c.supplierCircuitId?.toLowerCase() === cand ||
                        (Array.isArray(c.vendorCircuits) && c.vendorCircuits.some((vc: any) => vc.supplierCircuitId?.toLowerCase() === cand))
                    )
                );

                if (matchedCircuit) {
                    setTicketCircuit((prev: any) => prev || matchedCircuit);
                }

                if (matchedCircuit && matchedCircuit.clientId) {
                    clientService.getAllClients().then(clients => {
                        if (isCancelled) return;
                        const found = clients.find(c => c.id === matchedCircuit.clientId);
                        const clientTo = (found && found.emails && found.emails.length > 0)
                            ? [found.emails[0]]
                            : safeClientFallbackTo;

                        setTabRecipients(prev => (prev.client ? {
                            ...prev,
                            client: {
                                ...prev.client,
                                to: clientTo
                            }
                        } : prev));

                        setEmailForm(prev => {
                            if (activeTab !== 'client') return prev;
                            return {
                                ...prev,
                                to: clientTo,
                                subject: getLockedSubject('client')
                            };
                        });
                    }).catch(() => {
                        if (isCancelled) return;
                        setEmailForm(prev => (activeTab === 'client' ? { ...prev, to: safeClientFallbackTo, subject: lockedClientSubject } : prev));
                    });
                } else {
                    setEmailForm(prev => (activeTab === 'client' ? { ...prev, to: safeClientFallbackTo, subject: lockedClientSubject } : prev));
                }
            }).catch(() => {
                if (isCancelled) return;
                setEmailForm(prev => (activeTab === 'client' ? { ...prev, to: safeClientFallbackTo, subject: lockedClientSubject } : prev));
            });

        } else if (activeTab.startsWith('vendor')) {
            const isSpecificVendor = activeTab.startsWith('vendor_');
            const specificVendorId = isSpecificVendor ? activeTab.replace('vendor_', '') : undefined;

            // Fetch dynamically on vendor tab click - pass specific vendorId if multi-vendor
            ticketService.getVendorEmails(ticket.id, specificVendorId).then(emails => {
                if (isCancelled) return;
                const lockedSub = getLockedSubject(activeTab);

                const safeVendorEmails = (emails || []).filter((e: string) => !isClientAddress(e));
                if (safeVendorEmails.length > 0) {
                    setVendorEmailsByTab(prev => ({
                        ...prev,
                        [currentTab]: safeVendorEmails
                    }));
                }

                setTabRecipients(prev => (prev[currentTab] ? {
                    ...prev,
                    [currentTab]: {
                        ...prev[currentTab],
                        to: safeVendorEmails
                    }
                } : prev));

                setEmailForm(prev => {
                    if (activeTab !== currentTab) return prev;
                    return {
                        ...prev,
                        to: safeVendorEmails,
                        subject: lockedSub
                    };
                });

                // Fetch the vendor name associated specifically with the connected circuit
                circuitService.getAllCircuits().then(circuits => {
                    if (isCancelled) return;
                    const cktCandidates = [confirmedCircuit, ticket.circuitId, ticket.header]
                        .filter((v): v is string => Boolean(v && v.trim()))
                        .map(v => v.trim().toLowerCase());
                    const matchedCircuit = circuits.find(c =>
                        cktCandidates.some(cand =>
                            c.id?.toLowerCase() === cand ||
                            c.customerCircuitId?.toLowerCase() === cand ||
                            c.supplierCircuitId?.toLowerCase() === cand ||
                            (Array.isArray(c.vendorCircuits) && c.vendorCircuits.some((vc: any) => vc.supplierCircuitId?.toLowerCase() === cand))
                        )
                    );

                    if (matchedCircuit) {
                        let targetVendor = null;

                        if (specificVendorId && matchedCircuit.isMultiVendor && matchedCircuit.vendorCircuits) {
                            const vc = matchedCircuit.vendorCircuits.find((v: any) => v.vendorId === specificVendorId);
                            if (vc && vc.vendor) {
                                targetVendor = vc.vendor;
                            }
                        } else if (matchedCircuit.vendor) {
                            targetVendor = matchedCircuit.vendor;
                        }

                        if (targetVendor) {
                            setVendorName(targetVendor.name);
                            vendorService.getAllVendors().then(vendors => {
                                if (isCancelled) return;
                                const fullVendor = vendors.find(v => v.id === targetVendor?.id || v.name === targetVendor?.name);
                                if (fullVendor && fullVendor.emails && fullVendor.emails.length > 0) {
                                    const safeFullVendorEmails = fullVendor.emails.filter((e: string) => !isClientAddress(e));
                                    setVendorEmailsByTab(prev => ({
                                        ...prev,
                                        [currentTab]: safeFullVendorEmails
                                    }));
                                    setTabRecipients(prev => (prev[currentTab] ? {
                                        ...prev,
                                        [currentTab]: {
                                            ...prev[currentTab],
                                            to: safeFullVendorEmails
                                        }
                                    } : prev));
                                    setEmailForm(prev => (activeTab === currentTab ? { ...prev, to: safeFullVendorEmails } : prev));
                                }
                            }).catch(console.error);
                        } else {
                            setVendorName('EdgeStone Vendor');
                        }

                    } else {
                        setVendorName('EdgeStone Vendor');
                    }
                }).catch(() => {
                    if (!isCancelled) setVendorName('EdgeStone Vendor');
                });
            }).catch(err => {
                if (isCancelled) return;
                console.error("Failed to fetch vendor emails", err);
                setEmailForm(prev => (activeTab === currentTab ? {
                    ...prev,
                    to: [],
                    subject: getLockedSubject(activeTab)
                } : prev));
                setVendorName('EdgeStone Vendor');
            });
        }

        // Aggregate CCs separately for Client tab vs Vendor tab so they never bleed into each other
        const tabSnapshot = tabRecipients[activeTab];
        const targetBcc: string[] = tabSnapshot?.bcc || [];

        setEmailForm(prev => {
            const toLowerSet = new Set((prev.to || []).map(e => (e || '').toLowerCase().trim()));
            const resolvedCc = tabSnapshot?.ccTouched
                ? (tabSnapshot.cc || [])
                : getDefaultCcsForTab(activeTab, prev.to);
            const cleanCc = resolvedCc.filter(e => !toLowerSet.has(e.toLowerCase().trim()));
            if (cleanCc.length > 0 || targetBcc.length > 0) {
                setShowCc(true);
            }
            return {
                ...prev,
                cc: cleanCc,
                bcc: targetBcc.filter(e => !toLowerSet.has(e.toLowerCase().trim()) && !cleanCc.some(c => c.toLowerCase().trim() === e.toLowerCase().trim()))
            };
        });

        return () => {
            isCancelled = true;
        };
    }, [activeTab, ticket.email, ticket.header, ticket.id, confirmedCircuit, ticket.circuitId, ticket.cc, liveTicketCc, replies, ticketCircuit, getDefaultCcsForTab, isClientAddress]);

    // Ensure subject line is locked and populated when opening the email modal or when circuit details finish loading
    useEffect(() => {
        if (showEmailModal) {
            setEmailForm(prev => ({
                ...prev,
                subject: getLockedSubject(activeTab)
            }));
        }
    }, [showEmailModal, activeTab, replies, ticket.id, ticket.ticketId, confirmedCircuit, ticket.circuitId, ticketCircuit]);

    // Fetch dynamic circuits depending on current ticket vendor context
    useEffect(() => {
        circuitService.getAllCircuits().then(circuits => {
            const vendorId = vendorName && vendorName !== 'EdgeStone Vendor'
                ? circuits.find(c => c.vendor?.name === vendorName)?.vendorId
                : undefined;

            // Filter circuits dynamically based on vendor or client context to prevent mixing records
            const filtered = circuits.filter(c => {
                if (activeTab.startsWith('vendor') && vendorId) return c.vendorId === vendorId;
                if (ticket.clientId) return c.clientId === ticket.clientId;
                return true;
            });
            setDynamicCircuitOptions(filtered.map(c => c.customerCircuitId).filter(Boolean));
        }).catch(err => console.error(err));
    }, [activeTab, vendorName, ticket.clientId]);

    // Construct replies & live ticket.cc from ticket prop & keep fresh via auto-poll and notifications
    useEffect(() => {
        if (ticket.replies) {
            setReplies(ticket.replies);
        }
        if (Array.isArray(ticket.cc)) {
            setLiveTicketCc(ticket.cc);
        }
    }, [ticket]);

    useEffect(() => {
        let isMounted = true;
        const fetchLatestReplies = async () => {
            try {
                const allTickets = await ticketService.getAllTickets();
                if (!isMounted) return;
                const fresh = allTickets.find(t => t.id === ticket.id);
                if (fresh?.replies) {
                    setReplies(fresh.replies);
                }
                if (Array.isArray(fresh?.cc)) {
                    setLiveTicketCc(fresh.cc);
                }
                if (fresh?.status) {
                    setTicketStatus(fresh.status);
                }
            } catch (err) {
                console.error('Failed to sync ticket replies:', err);
            }
        };

        // Fetch fresh replies on mount
        fetchLatestReplies();

        // Listen for new notifications in real-time
        const handleNewNotification = () => {
            fetchLatestReplies();
        };
        window.addEventListener('new_notification', handleNewNotification);

        // Auto-poll every 10 seconds while ticket is open
        const pollInterval = setInterval(fetchLatestReplies, 10000);

        return () => {
            isMounted = false;
            window.removeEventListener('new_notification', handleNewNotification);
            clearInterval(pollInterval);
        };
    }, [ticket.id]);

    // Load signatures and auto-insert default reply signature
    useEffect(() => {
        if (!user?.id) return;
        signatureService.getSignatures(user.id).then(sigs => {
            setSignatures(sigs);
            // Auto-select default for replies
            const defaultReply = sigs.find(s => s.defaultFor === 'reply' || s.defaultFor === 'both');
            if (defaultReply) {
                setActiveSignatureId(defaultReply.id);
                setSignatureHtml(defaultReply.content); // Store real HTML
            }
        }).catch(() => {/* silent — signatures are optional */ });
    }, [user?.id]);



    // Convert plain text body to safe HTML paragraphs
    const plainTextToHtml = (text: string): string => {
        return text
            .split('\n')
            .map(line => line.trim() === '' ? '<br>' : `<span>${line.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</span>`)
            .join('<br>');
    };

    const applySignature = (sig: Signature | null) => {
        setActiveSignatureId(sig?.id || null);
        if (!sig) {
            setSignatureHtml(''); // Clear stored HTML
            return;
        }
        setSignatureHtml(sig.content); // Store RAW HTML
    };

    const handleConfirm = async () => {
        const newStatus = 'In Progress';

        // Optimistic UI update — show changes instantly while API call is in-flight
        setTicketStatus(newStatus);
        setConfirmedCircuit(selectedCircuit);
        setConfirmedPriority(selectedPriority);
        setShowCircuitModal(false);

        // Persist to localStorage as a UI cache (so it survives within this session)
        localStorage.setItem(`confirmed_circuit_${ticket.id}`, 'true');
        localStorage.setItem(`confirmed_circuit_id_${ticket.id}`, selectedCircuit);
        localStorage.setItem(`confirmed_priority_${ticket.id}`, selectedPriority);
        localStorage.setItem(`ticket_status_${ticket.id}`, newStatus);

        // Persist to DB — this is what other accounts will see
        try {
            await ticketService.updateTicket(ticket.id, {
                circuitId: selectedCircuit,
                priority: selectedPriority,
                status: newStatus,
            });
            if (dashboardData?.refresh) {
                dashboardData.refresh().catch(console.error);
            }
        } catch (error: any) {
            console.error('Failed to save circuit/priority to DB:', error);
            // UI already updated — don't block the agent, just log it
        }
    };

    const handlePriorityChange = async (newPriority: string) => {
        if (!newPriority) return;
        const currentP = confirmedPriority || ticket.priority;
        if (newPriority.toLowerCase() === (currentP || '').toLowerCase()) {
            return;
        }

        const prevPriority = confirmedPriority || ticket.priority;
        setConfirmedPriority(newPriority);
        setSelectedPriority(newPriority);
        localStorage.setItem(`confirmed_priority_${ticket.id}`, newPriority);

        setIsUpdatingPriority(true);
        const toastId = toast.loading(`Updating priority to ${newPriority}...`);
        try {
            await ticketService.updateTicket(ticket.id, {
                priority: newPriority
            });
            toast.success(`Priority updated to ${newPriority}`, { id: toastId });
            if (dashboardData?.refresh) {
                dashboardData.refresh().catch(console.error);
            }
        } catch (error: any) {
            console.error('Failed to update priority:', error);
            setConfirmedPriority(prevPriority);
            setSelectedPriority(prevPriority);
            localStorage.setItem(`confirmed_priority_${ticket.id}`, prevPriority);
            toast.error(error.response?.data?.message || 'Failed to update priority', { id: toastId });
        } finally {
            setIsUpdatingPriority(false);
        }
    };

    const handleReopenTicket = async () => {
        await handleStatusChange('In progress');
    };

    const handleStatusChange = async (newStatus: string) => {
        const toastId = toast.loading('Updating status...');
        try {
            setIsUpdatingStatus(true);
            const isMaintenanceStatus = newStatus.toLowerCase() === 'maintenance';
            // When tagging as Maintenance, set isMaintenance=true so it moves to Maintenance bucket
            // When moving away from Maintenance, set isMaintenance=false
            const wasMaintenanceStatus = ticketStatus.toLowerCase() === 'maintenance';
            const updates: Record<string, any> = { status: newStatus };
            if (isMaintenanceStatus) updates.isMaintenance = true;
            else if (wasMaintenanceStatus) updates.isMaintenance = false;

            await ticketService.updateTicket(ticket.id, updates);

            setTicketStatus(newStatus);
            localStorage.setItem(`ticket_status_${ticket.id}`, newStatus);

            if (newStatus.toLowerCase() === 'closed') {
                if (!ticket.circuitId && !confirmedCircuit) {
                    toast.error("⚠️ Notice: Ticket has no Circuit ID assigned. SLA availability cannot be tracked.", { duration: 5000 });
                }
                const dateStr = nowDateIST();
                const timeStr = nowTimeIST();
                const fullStr = `${dateStr} • ${timeStr}`;
                setClosedAt(fullStr);
                localStorage.setItem(`ticket_closed_at_${ticket.id}`, fullStr);
            } else {
                setClosedAt('');
                localStorage.removeItem(`ticket_closed_at_${ticket.id}`);
            }

            toast.success(`Status updated to ${newStatus}`, { id: toastId });
        } catch (error: any) {
            console.error('Failed to update status:', error);
            toast.error(`Failed to update ticket status: ${error.message}`, { id: toastId });
        } finally {
            setIsUpdatingStatus(false);
        }
    };




    const handleSendReply = async () => {
        const hasContent = replyHtml.trim() || replyText.trim() || signatureHtml || attachments.length > 0;
        if (!hasContent) return;

        if (!emailForm.to || emailForm.to.length === 0) {
            toast.error('Please specify at least one recipient email address in the "To" field.');
            return;
        }

        // ── Build the plain-text body ──
        const plainBody = replyText.trim() || replyHtml.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

        // ── Build the full HTML email body ────────────────────────────
        // If rich HTML is provided, use it directly (preserving tables, fonts, bold, etc.)
        const htmlBody = replyHtml.trim() ? replyHtml : plainTextToHtml(plainBody);
        const htmlSignature = signatureHtml
            ? `<br><br><div style="border-top:1px solid #e2e8f0;margin-top:16px;padding-top:12px;">${signatureHtml}</div>`
            : '';
        const fullHtmlContent = `<div style="font-family:Segoe UI,Arial,sans-serif;font-size:14px;color:#0f172a;line-height:1.6;">${htmlBody}${htmlSignature}</div>`;

        try {
            setIsSending(true);

            let uploadedAttachments: any[] = [];
            if (attachments.length > 0) {
                uploadedAttachments = await ticketService.uploadAttachments(attachments);
            }

            // Send to client or vendor based on the active tab
            // Always prioritize freshly computed getLockedSubject(activeTab) to prevent stale cross-tab subject leakage
            let newReply;
            const finalSubject = getLockedSubject(activeTab) || emailForm.subject.trim();
            if (activeTab.startsWith('vendor')) {
                const vendorId = activeTab.replace('vendor_', '');
                newReply = await ticketService.replyToVendor(ticket.id, {
                    ...emailForm,
                    subject: finalSubject,
                    message: plainBody,
                    htmlContent: fullHtmlContent,
                    attachments: uploadedAttachments,
                    vendorId: vendorId !== 'vendor' ? vendorId : undefined
                });

                if (finalSubject) {
                    localStorage.setItem(`vendor_subject_${ticket.id}_${activeTab}`, finalSubject);
                }
                localStorage.removeItem(`ticket_vendor_cc_${ticket.id}_${activeTab}`);
            } else {
                newReply = await ticketService.replyToTicket(ticket.id, plainBody, fullHtmlContent, uploadedAttachments, {
                    ...emailForm,
                    subject: finalSubject
                });
                localStorage.removeItem(`ticket_client_cc_${ticket.id}`);
            }

            // Update local state
            const updatedReplies = [...replies, newReply];
            setReplies(updatedReplies);

            // Clear form
            setReplyText('');
            setReplyHtml('');
            setAttachments([]);
            setEmailForm(prev => ({
                ...prev,
                cc: [],
                bcc: []
            }));
            setTabRecipients(prev => {
                const next = { ...prev };
                delete next[activeTab];
                return next;
            });
            setShowCc(false);
            setShowEmailModal(false);

            // Auto-move to In Progress if currently Open (client replies only)
            if (activeTab === 'client' && ticketStatus.toLowerCase() === 'open') {
                try {
                    await ticketService.updateTicket(ticket.id, { status: 'In Progress' });
                    setTicketStatus('In Progress');
                    localStorage.setItem(`ticket_status_${ticket.id}`, 'In Progress');
                } catch (error) {
                    console.error('Failed to auto-update status to In Progress:', error);
                }
            }

        } catch (error: any) {
            console.error('Failed to send reply:', error);
            const rawMsg = String(error?.message || '');
            const isTechnicalDump =
                rawMsg.includes('prisma.') ||
                rawMsg.includes('PrismaClient') ||
                rawMsg.includes('Invalid `') ||
                /\{\s*where:\s*\{/.test(rawMsg) ||
                rawMsg.includes('TypeError') ||
                rawMsg.includes('SyntaxError') ||
                rawMsg.length > 220;

            const friendlyMsg = isTechnicalDump
                ? 'Safety mechanism active: Sending is temporarily restricted while verifying thread & client confidentiality. Please refresh and try again.'
                : (rawMsg || 'Failed to send reply. Please try again.');

            toast.error(friendlyMsg, { duration: 5000 });
        } finally {
            setIsSending(false);
        }
    };


    const MAX_FILE_SIZE_BYTES = 20 * 1024 * 1024; // 20MB limit
    const MAX_FILES_ALLOWED = 10;

    const formatFileSize = (bytes?: number) => {
        if (!bytes || isNaN(bytes)) return '';
        if (bytes < 1024) return `${bytes} B`;
        if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
        return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    };

    const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        if (e.target.files) {
            const newFiles = Array.from(e.target.files);
            const validFiles: File[] = [];
            const oversizedFiles: string[] = [];

            newFiles.forEach(file => {
                if (file.size > MAX_FILE_SIZE_BYTES) {
                    oversizedFiles.push(`"${file.name}" (${formatFileSize(file.size)})`);
                } else {
                    validFiles.push(file);
                }
            });

            if (oversizedFiles.length > 0) {
                toast.error(`File size limit of 20MB exceeded for: ${oversizedFiles.join(', ')}`);
            }

            setAttachments(prev => {
                const combined = [...prev, ...validFiles];
                if (combined.length > MAX_FILES_ALLOWED) {
                    toast.error(`Maximum ${MAX_FILES_ALLOWED} attachments allowed. Excess files were not added.`);
                    return combined.slice(0, MAX_FILES_ALLOWED);
                }
                return combined;
            });
        }
        e.target.value = '';
    };

    const removeAttachment = (index: number) => {
        setAttachments(prev => prev.filter((_, i) => i !== index));
    };

    const addRecipient = (field: 'to' | 'cc' | 'bcc', value: string) => {
        const email = value.trim().replace(/,$/, '');
        if (email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            // RULE 1 (P1 CONFIDENTIALITY): Strictly block adding Client addresses to Vendor emails and Upstream Vendor addresses to Client emails
            if (activeTab.startsWith('vendor') && isClientAddress(email)) {
                toast.error('Confidentiality safeguard: Client email addresses cannot be added to Vendor communications.');
                return;
            }
            if (activeTab === 'client' && isAssignedVendorAddress(email)) {
                toast.error('Confidentiality safeguard: Upstream vendor email addresses cannot be added to Client communications.');
                return;
            }

            const cleanLower = email.toLowerCase();
            setEmailForm(prev => {
                if (prev[field].some(e => e.toLowerCase() === cleanLower)) return prev;

                let nextTo = [...prev.to];
                let nextCc = [...prev.cc];
                let nextBcc = [...prev.bcc];

                if (field === 'to') {
                    nextTo.push(email);
                    nextCc = nextCc.filter(e => e.toLowerCase() !== cleanLower);
                    nextBcc = nextBcc.filter(e => e.toLowerCase() !== cleanLower);
                } else if (field === 'cc') {
                    if (nextTo.some(e => e.toLowerCase() === cleanLower)) return prev;
                    nextCc.push(email);
                    nextBcc = nextBcc.filter(e => e.toLowerCase() !== cleanLower);
                } else {
                    if (nextTo.some(e => e.toLowerCase() === cleanLower) || nextCc.some(e => e.toLowerCase() === cleanLower)) return prev;
                    nextBcc.push(email);
                }

                setTabRecipients(tPrev => ({
                    ...tPrev,
                    [activeTab]: {
                        to: nextTo,
                        cc: nextCc,
                        bcc: nextBcc,
                        ccTouched: field === 'cc' ? true : Boolean(tPrev[activeTab]?.ccTouched)
                    }
                }));

                if (activeTab.startsWith('vendor')) {
                    localStorage.removeItem(`ticket_vendor_cc_${ticket.id}_${activeTab}`);
                } else if (activeTab === 'client') {
                    localStorage.removeItem(`ticket_client_cc_${ticket.id}`);
                }

                return {
                    ...prev,
                    to: nextTo,
                    cc: nextCc,
                    bcc: nextBcc
                };
            });
        }
    };

    const removeRecipient = (field: 'to' | 'cc' | 'bcc', index: number) => {
        setEmailForm(prev => {
            const nextField = prev[field].filter((_, i) => i !== index);
            const nextTo = field === 'to' ? nextField : prev.to;
            const nextCc = field === 'cc' ? nextField : prev.cc;
            const nextBcc = field === 'bcc' ? nextField : prev.bcc;

            setTabRecipients(tPrev => ({
                ...tPrev,
                [activeTab]: {
                    to: nextTo,
                    cc: nextCc,
                    bcc: nextBcc,
                    ccTouched: field === 'cc' ? true : Boolean(tPrev[activeTab]?.ccTouched)
                }
            }));

            if (field === 'cc') {
                if (activeTab.startsWith('vendor')) {
                    localStorage.removeItem(`ticket_vendor_cc_${ticket.id}_${activeTab}`);
                } else if (activeTab === 'client') {
                    localStorage.removeItem(`ticket_client_cc_${ticket.id}`);
                }
            }
            return {
                ...prev,
                [field]: nextField
            };
        });
    };

    // vendorEmail removed (declared at top)

    const priorityOptions = [
        { label: 'High', color: 'text-red-500', bars: [true, true, true] },
        { label: 'Medium', color: 'text-orange-500', bars: [true, true, false] },
        { label: 'Low', color: 'text-green-500', bars: [true, false, false] }
    ];

    const PriorityIcon = ({ bars, type }: { bars: boolean[], type: 'High' | 'Medium' | 'Low' }) => (
        <div className="flex items-end gap-[2px] h-3.5 flex-shrink-0">
            {bars.map((active, i) => {
                let colorClass = 'bg-gray-100';
                if (active) {
                    if (type === 'High') colorClass = 'bg-[#EF4444]';
                    if (type === 'Medium') colorClass = 'bg-[#F59E0B]';
                    if (type === 'Low') colorClass = 'bg-[#22C55E]';
                }
                return (
                    <div
                        key={i}
                        className={`w-[3.5px] rounded-full transition-all duration-300 ${colorClass} ${i === 0 ? 'h-1.5' : i === 1 ? 'h-2.5' : 'h-3.5'}`}
                    />
                );
            })}
        </div>
    );

    return (
        <div className="flex flex-col h-full bg-white relative font-sans">
            {/* Header Area */}
            <div className="flex flex-col border-b border-gray-100 w-full relative z-20">
                <div className="flex flex-col xl:flex-row items-start xl:items-center justify-between px-4 sm:px-6 py-4 gap-4 w-full">
                    <div className="flex items-center gap-2 sm:gap-4 text-[16px] sm:text-[18px] text-gray-500 font-medium flex-1 min-w-0 w-full pr-0 xl:pr-4">
                        <button
                            onClick={onBack}
                            className="p-1.5 hover:bg-gray-100 rounded-lg transition-all text-gray-400 hover:text-gray-900 border border-transparent hover:border-gray-200 flex-shrink-0"
                            title="Back to Tickets"
                        >
                            <ChevronLeft size={20} strokeWidth={2.5} />
                        </button>
                        <div className="flex items-center gap-2 flex-nowrap min-w-0 flex-1">
                            <button onClick={onBack} className="hover:text-gray-900 transition-colors flex-shrink-0 hidden sm:block">Tickets</button>
                            <span className="flex-shrink-0 hidden sm:block">/</span>
                            <div className="group flex-1 min-w-0 flex items-center">
                                <span className="text-gray-900 font-bold truncate cursor-help max-w-full" title={ticket.header}>{ticket.header}</span>
                            </div>
                        </div>
                    </div>

                    <div className="flex flex-row items-center gap-3 sm:gap-6 relative flex-shrink-0 w-full xl:w-auto justify-between xl:justify-end">
                        <div className="flex items-center gap-4">
                            <button
                                onClick={handleRefresh}
                                disabled={isRefreshing}
                                className="relative p-2.5 bg-white text-gray-500 hover:bg-red-50 hover:text-brand-red shadow-sm hover:shadow-md border border-gray-100 rounded-full transition-all duration-300 focus:outline-none active:scale-95 group hidden sm:block disabled:opacity-50"
                                title="Refresh Conversation"
                            >
                                <RefreshCw size={20} className={`transition-transform duration-700 ${isRefreshing ? 'animate-spin' : 'group-hover:rotate-180'}`} />
                            </button>
                            <NotificationDropdown />
                        </div>
                        <div className="overflow-x-auto scrollbar-hide max-w-full">
                            <GlobalClock />
                        </div>
                    </div>
                </div>

                <div className="flex items-center justify-between px-6">
                    <div className="flex items-center gap-8">

                        {(ticket.ticketType !== 'Vendor' || Boolean(ticket.clientId) || replies.some(r => isReplyForTab(r, 'client', ticketCircuit))) && (
                            <button
                                onClick={() => switchTab('client')}
                                className={`flex items-center gap-2 py-4 text-[14px] font-bold transition-all border-b-2 ${activeTab === 'client' ? 'border-gray-900 text-gray-900' : 'border-transparent text-gray-400 hover:text-gray-600'}`}
                            >
                                <User size={18} />
                                Client
                                {replies.filter(r => isReplyForTab(r, 'client', ticketCircuit)).length > 0 && (
                                    <span className="ml-1 px-1.5 py-0.5 text-[10px] font-bold bg-indigo-500 text-white rounded-full">
                                        {replies.filter(r => isReplyForTab(r, 'client', ticketCircuit)).length}
                                    </span>
                                )}
                            </button>
                        )}
                        {ticketCircuit?.isMultiVendor && ticketCircuit?.vendorCircuits ? (
                            ticketCircuit.vendorCircuits.slice(0, 4).map((vc: any, idx: number) => {
                                const count = replies.filter(r => isReplyForTab(r, `vendor_${vc.vendorId}`, ticketCircuit)).length;
                                return (
                                    <button
                                        key={vc.vendorId || idx}
                                        onClick={() => switchTab(`vendor_${vc.vendorId}`)}
                                        className={`flex items-center gap-2 py-4 text-[14px] font-bold transition-all border-b-2 ${activeTab === `vendor_${vc.vendorId}` ? 'border-gray-900 text-gray-900' : 'border-transparent text-gray-400 hover:text-gray-600'}`}
                                    >
                                        <User size={18} />
                                        {vc.vendor?.name || `Vendor ${idx + 1}`}
                                        {count > 0 && (
                                            <span className="ml-1 px-1.5 py-0.5 text-[10px] font-bold bg-orange-500 text-white rounded-full">
                                                {count}
                                            </span>
                                        )}
                                    </button>
                                );
                            })
                        ) : (
                            <button
                                onClick={() => switchTab('vendor')}
                                className={`flex items-center gap-2 py-4 text-[14px] font-bold transition-all border-b-2 ${activeTab === 'vendor' ? 'border-gray-900 text-gray-900' : 'border-transparent text-gray-400 hover:text-gray-600'}`}
                            >
                                <User size={18} />
                                Vendor
                                {replies.filter(r => r && (r.category === 'vendor' || r.category?.startsWith('vendor_') || r.type === 'vendor')).length > 0 && (
                                    <span className="ml-1 px-1.5 py-0.5 text-[10px] font-bold bg-orange-500 text-white rounded-full">
                                        {replies.filter(r => r && (r.category === 'vendor' || r.category?.startsWith('vendor_') || r.type === 'vendor')).length}
                                    </span>
                                )}
                            </button>
                        )}

                    </div>

                    <div className="flex items-center gap-3">
                        <div className="flex items-center gap-2 bg-[#F5F2F9] text-[#A688C4] text-[11px] font-bold px-2 py-1 rounded-md">
                            ##{ticket.ticketId}
                        </div>
                    </div>
                </div>
            </div>

            {/* Main Content Area */}
            <div className="flex-1 flex flex-col lg:flex-row overflow-hidden">
                {/* Left Conversation Area */}
                <div className="flex-1 min-w-0 flex flex-col p-4 sm:p-8 space-y-6 overflow-y-auto bg-gray-50/30 scrollbar-hide relative">
                    {isRefreshing && (
                        <div className="absolute inset-0 bg-gray-50/50 backdrop-blur-[2px] z-20 flex items-center justify-center transition-all duration-300 animate-in fade-in">
                            <div className="bg-white/95 shadow-xl border border-gray-100/80 rounded-2xl p-4 flex items-center gap-3">
                                <Loader2 className="w-5 h-5 text-brand-red animate-spin" />
                                <span className="text-[13px] font-bold text-gray-700">Syncing conversation...</span>
                            </div>
                        </div>
                    )}

                    {/* Original Client Message (Always visible but maybe distinct based on user preference) */}
                    {activeTab === 'client' && (
                        ticket.ticketType === 'Vendor' ? (
                            <div className="flex gap-4 group">
                                <div className="w-10 h-10 rounded-full bg-indigo-100 flex items-center justify-center text-indigo-600 font-bold text-sm shadow-sm flex-shrink-0">
                                    {(ticket.client?.name?.[0] || ticketCircuit?.client?.name?.[0] || 'C').toUpperCase()}
                                </div>
                                <div className="flex-1">
                                    <div className="bg-white border border-gray-100 rounded-2xl p-6 shadow-sm relative">
                                        <div className="flex items-start justify-between mb-4">
                                            <div className="space-y-0.5">
                                                <div className="flex items-center gap-1.5">
                                                    <span className="text-[15px] font-bold text-gray-900">{ticket.client?.name || ticketCircuit?.client?.name || 'Client'}</span>
                                                    <span className="text-[14px] text-gray-400 font-medium">&lt;{(ticket.client?.emails && ticket.client.emails[0]) || (ticketCircuit?.client?.emails && ticketCircuit.client.emails[0]) || 'client@contact'}&gt;</span>
                                                </div>
                                                <p className="text-[13px] text-gray-400 font-medium">Circuit: {confirmedCircuit || ticket.circuitId}</p>
                                            </div>
                                            <div className="flex items-center gap-4 text-gray-400">
                                                <span className="text-[13px] font-medium">Client Coordination Thread</span>
                                                <div className="flex items-center gap-2.5">
                                                    <button className="hover:text-gray-600" onClick={() => setShowEmailModal(true)}><ReplyIcon size={16} className="-scale-x-100" /></button>
                                                </div>
                                            </div>
                                        </div>

                                        <div className="text-[14px] text-gray-500 leading-relaxed font-medium italic">
                                            This thread is for client coordination regarding this maintenance window. Use the Reply button below to notify or update the client.
                                        </div>
                                        <div className="absolute left-[-17px] top-5 w-4 h-4 bg-white border-l border-b border-gray-100 rotate-45"></div>
                                    </div>
                                </div>
                            </div>
                        ) : (
                            <div className="flex gap-4 group">
                                <div className="w-10 h-10 rounded-full bg-indigo-100 flex items-center justify-center text-indigo-600 font-bold text-sm shadow-sm flex-shrink-0">
                                    {ticket.name[0].toUpperCase()}
                                </div>
                                <div className="flex-1">
                                    <div className="bg-white border border-gray-100 rounded-2xl p-6 shadow-sm relative">
                                        <div className="flex items-start justify-between mb-4">
                                            <div className="space-y-0.5">
                                                <div className="flex items-center gap-1.5">
                                                    <span className="text-[15px] font-bold text-gray-900">{ticket.name}</span>
                                                    <span className="text-[14px] text-gray-400 font-medium">&lt;{ticket.email}&gt;</span>
                                                </div>
                                                <p className="text-[13px] text-gray-400 font-medium">To: support@edgestone.in</p>
                                            </div>
                                            <div className="flex items-center gap-4 text-gray-400">
                                                <span className="text-[13px] font-medium">{formatDateWithTZ(ticket.createdAt || ticket.date, globalTimeZone, { day: 'numeric', month: 'short', year: 'numeric' })} • {ticket.receivedAt ? formatTimeWithTZ(ticket.receivedAt, globalTimeZone) : formatTimeWithTZ(ticket.createdAt, globalTimeZone)} hrs</span>
                                                <div className="flex items-center gap-2.5">
                                                    <button className="hover:text-gray-600"><CornerUpLeft size={16} /></button>
                                                    <button className="hover:text-gray-600" onClick={() => setShowEmailModal(true)}><ReplyIcon size={16} className="-scale-x-100" /></button>
                                                    <button className="hover:text-gray-600"><MoreVertical size={16} /></button>
                                                </div>
                                            </div>
                                        </div>

                                        <div className="text-[14px] text-gray-600 leading-relaxed font-medium space-y-4 break-words">
                                            <MessageBodyRenderer
                                                text={replies.length > 0 && replies[0].type === 'client' ? replies[0].text : 'No message content available'}
                                                rawHtml={replies.length > 0 && replies[0].type === 'client' ? replies[0].rawHtml : undefined}
                                            />
                                            {((replies.length > 0 && replies[0].attachments && replies[0].attachments.length > 0) || (ticket.attachments && ticket.attachments.length > 0)) && (
                                                <div className="mt-3 flex flex-col gap-2">
                                                    {((replies.length > 0 && replies[0].attachments && replies[0].attachments.length > 0) ? replies[0].attachments : (ticket.attachments || [])).map((att: any, idx: number) => (
                                                        <AttachmentItemRenderer key={idx} att={att} index={idx} />
                                                    ))}
                                                </div>
                                            )}
                                        </div>
                                        <div className="absolute left-[-17px] top-5 w-4 h-4 bg-white border-l border-b border-gray-100 rotate-45"></div>
                                    </div>
                                </div>
                            </div>
                        )
                    )}

                    {activeTab.startsWith('vendor') && (
                        <div className="flex gap-4 group">
                            <div className="w-10 h-10 rounded-full bg-orange-100 flex items-center justify-center text-orange-600 font-bold text-sm shadow-sm flex-shrink-0">
                                {vendorName ? vendorName.slice(0, 2).toUpperCase() : 'VN'}
                            </div>
                            <div className="flex-1">
                                <div className="bg-white border border-gray-100 rounded-2xl p-6 shadow-sm relative">
                                    <div className="flex items-start justify-between mb-4">
                                        <div className="space-y-0.5">
                                            <div className="flex items-center gap-1.5">
                                                <span className="text-[15px] font-bold text-gray-900">{vendorName || 'EdgeStone Vendor'}</span>
                                                <span className="text-[14px] text-gray-400 font-medium">&lt;{displayVendorEmail}&gt;</span>
                                            </div>
                                            <p className="text-[13px] text-gray-400 font-medium">To: support@edgestone.in</p>
                                        </div>
                                        <div className="flex items-center gap-4 text-gray-400">
                                            {ticketCircuit?.isMultiVendor ? <span className="text-[13px] font-medium">{vendorName || 'Vendor'} Communication Thread</span> : <span className="text-[13px] font-medium">Vendor Communication Thread</span>}
                                            <div className="flex items-center gap-2.5">
                                                <button className="hover:text-gray-600" onClick={() => setShowEmailModal(true)}><ReplyIcon size={16} className="-scale-x-100" /></button>
                                                <button className="hover:text-gray-600"><MoreVertical size={16} /></button>
                                            </div>
                                        </div>
                                    </div>
                                    <div className="text-[14px] text-gray-500 leading-relaxed font-medium italic">
                                        This thread is for coordination with the vendor NOC team. Use the Reply button below to send an email to the vendor.
                                    </div>
                                    <div className="absolute left-[-17px] top-5 w-4 h-4 bg-white border-l border-b border-gray-100 rotate-45"></div>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* Closed Ticket Notice Banner */}
                    {ticketStatus.toLowerCase() === 'closed' && (
                        <div className="bg-red-50/95 border border-red-200 rounded-xl p-3.5 flex items-center justify-between shadow-2xs mb-2">
                            <div className="flex items-center gap-2.5">
                                <span className="w-2.5 h-2.5 rounded-full bg-red-500"></span>
                                <span className="text-[13px] font-semibold text-red-900">
                                    This ticket is currently Closed. Review the latest replies below and click Reopen Ticket if you want to resume the conversation.
                                </span>
                            </div>
                            <button
                                onClick={handleReopenTicket}
                                className="text-[12px] font-bold text-red-700 hover:text-red-800 bg-white border border-red-300 px-3 py-1.5 rounded-lg shadow-2xs hover:bg-red-50 transition-colors cursor-pointer flex items-center gap-1.5 flex-shrink-0"
                            >
                                <CornerUpLeft size={14} />
                                Reopen Ticket
                            </button>
                        </div>
                    )}


                    {/* Auto Reply (Only in client tab for client tickets) */}
                    {activeTab === 'client' && ticket.ticketType !== 'Vendor' && (
                        <div className="flex gap-4">
                            <div className="w-10 h-10 rounded-full bg-orange-100 flex items-center justify-center text-orange-600 font-bold text-sm shadow-sm flex-shrink-0">
                                ES
                            </div>
                            <div className="flex-1">
                                <div className="bg-white border border-gray-100 rounded-2xl p-6 shadow-sm relative">
                                    <div className="flex items-start justify-between mb-4">
                                        <div className="space-y-0.5">
                                            <div className="flex items-center gap-1.5">
                                                <span className="text-[15px] font-bold text-gray-900">No-reply Edgestone</span>
                                                <span className="text-[14px] text-gray-400 font-medium">&lt;support@edgestone.in&gt;</span>
                                            </div>
                                            <p className="text-[13px] text-gray-400 font-medium">To: {ticket.email}</p>
                                        </div>
                                        <div className="flex items-center gap-4 text-gray-400">
                                            <span className="text-[13px] font-medium">{formatDateWithTZ(ticket.createdAt || ticket.date, globalTimeZone)} • {(() => {
                                                const baseTime = ticket.receivedAt ? new Date(ticket.receivedAt) : new Date(ticket.createdAt);
                                                // Add 30 seconds for auto-reply simulation if exact time not recorded
                                                const autoReplyTime = new Date(baseTime.getTime() + 30000);
                                                return formatTimeWithTZ(autoReplyTime, globalTimeZone) + ' hrs';
                                            })()}</span>
                                            <div className="flex items-center gap-2.5">
                                                <button className="hover:text-gray-600 rotate-180" onClick={() => openReplyModal()}><ReplyIcon size={16} /></button>
                                                <button className="hover:text-gray-600"><MoreVertical size={16} /></button>
                                            </div>
                                        </div>
                                    </div>

                                    <div className="text-[14px] text-gray-600 leading-relaxed font-medium opacity-80 break-words">
                                        <p>Thank you for reaching out to us. We have received your ticket and our team will get back to you as soon as possible. Please note that this is an automated response and this email box is not be monitored.</p>
                                    </div>
                                    <div className="absolute left-[-17px] top-5 w-4 h-4 bg-white border-l border-b border-gray-100 rotate-45"></div>
                                </div>
                            </div>
                        </div>
                    )}

                    {activeTab === 'client' && ticket.ticketType !== 'Vendor' && <div className="ml-5 border-l-2 border-gray-100 py-1"></div>}

                    {replies.filter(r => isReplyForTab(r, activeTab, ticketCircuit)).map((reply, idx) => (
                        <React.Fragment key={idx}>
                            <div className="flex gap-4 group">
                                <div className={`w-10 h-10 rounded-full flex items-center justify-center font-bold text-sm shadow-sm flex-shrink-0 ${
                                    reply.type === 'agent'
                                        ? 'bg-orange-100 text-orange-600'
                                        : reply.type === 'vendor'
                                            ? 'bg-purple-100 text-purple-600'
                                            : 'bg-indigo-100 text-indigo-600'
                                }`}>
                                    {reply.type === 'agent'
                                        ? 'ES'
                                        : (reply.author ? reply.author.slice(0, 2).toUpperCase() : 'CL')}
                                </div>
                                <div className="flex-1">
                                    <div className="bg-white border border-gray-100 rounded-2xl p-6 shadow-sm relative hover:border-gray-200 transition-all">
                                        <div className="flex items-start justify-between mb-4">
                                            <div className="space-y-0.5">
                                                <div className="flex items-center gap-1.5 flex-wrap">
                                                    <span className="text-[15px] font-bold text-gray-900">{reply.author}</span>
                                                    <span className="text-[14px] text-gray-400 font-medium">
                                                        &lt;{reply.type === 'agent'
                                                            ? 'support@edgestone.in'
                                                            : (reply.to && reply.to.length > 0 && reply.to[0] !== 'support@edgestone.in'
                                                                ? reply.to[0]
                                                                : (reply.type === 'client' ? ticket.email : 'vendor@example.com'))}&gt;
                                                    </span>
                                                </div>
                                                <p className="text-[13px] text-gray-400 font-medium">
                                                    To: {reply.type === 'agent'
                                                        ? (reply.to?.length ? reply.to.join(', ') : (activeTab === 'client' ? ticket.email : 'Vendor NOC'))
                                                        : 'support@edgestone.in'}
                                                </p>
                                                {reply.cc && reply.cc.length > 0 && (
                                                    <p className="text-[12px] text-gray-400 font-medium">
                                                        Cc: {reply.cc.join(', ')}
                                                    </p>
                                                )}
                                            </div>
                                            <div className="flex items-center gap-4 text-gray-400">
                                                <span className="text-[13px] font-medium">
                                                    {reply.createdAt ? `${formatDateWithTZ(reply.createdAt, globalTimeZone, { day: 'numeric', month: 'short', year: 'numeric' })} • ${formatTimeWithTZ(reply.createdAt, globalTimeZone)} hrs` : `${reply.date} • ${reply.time}`}
                                                </span>
                                                <div className="flex items-center gap-2.5">
                                                    <button className="hover:text-gray-600 cursor-pointer" onClick={() => openReplyModal(reply)} title="Reply">
                                                        <CornerUpLeft size={16} />
                                                    </button>
                                                    <button className="hover:text-gray-600 cursor-pointer" onClick={() => openReplyModal(reply)} title="Reply to Thread">
                                                        <ReplyIcon size={16} className="-scale-x-100" />
                                                    </button>
                                                    <button className="hover:text-gray-600">
                                                        <MoreVertical size={16} />
                                                    </button>
                                                </div>
                                            </div>
                                        </div>

                                        <div className="text-[14px] text-gray-600 leading-relaxed font-medium space-y-4 break-words">
                                            <MessageBodyRenderer text={reply.text} rawHtml={reply.rawHtml} />
                                            {reply.attachments && reply.attachments.length > 0 && (
                                                <div className="mt-3 flex flex-col gap-2">
                                                    {reply.attachments.map((att: any, attIdx: number) => (
                                                        <AttachmentItemRenderer key={attIdx} att={att} index={attIdx} />
                                                    ))}
                                                </div>
                                            )}
                                        </div>

                                        <div className="absolute left-[-17px] top-5 w-4 h-4 bg-white border-l border-b border-gray-100 rotate-45"></div>
                                    </div>
                                </div>
                            </div>
                            <div className="ml-5 border-l-2 border-gray-100 py-1"></div>
                        </React.Fragment>
                    ))}

                    {/* Reply CTA */}
                    <div className="pt-4">
                        {ticket.isMaintenance ? (
                            <div className="flex items-center gap-4 flex-wrap">
                                {/* <div className="flex items-center gap-2 p-3 bg-orange-50 border border-orange-100 rounded-xl text-orange-600 text-[13px] font-bold">
                                    🔒 Maintenance Mode — awaiting vendor confirmation
                                </div> */}
                                {/* <button
                                    onClick={() => handleStatusChange('In Progress')}
                                    className="flex items-center gap-2 px-5 py-2.5 border border-green-600 rounded-lg text-[14px] font-bold text-green-600 hover:bg-green-50 transition-all active:scale-95"
                                >
                                    <CornerUpLeft size={16} />
                                    Maintenance Done — Re-Open
                                </button> */}
                                <button
                                    onClick={() => openReplyModal()}
                                    className="flex items-center gap-2 px-5 py-2.5 border border-gray-900 rounded-lg text-[14px] font-bold text-gray-900 hover:bg-gray-50 transition-all active:scale-95"
                                >
                                    <Mail size={16} />
                                    Reply {activeTab.startsWith('vendor') ? 'to Vendor' : ''}
                                </button>
                            </div>
                        ) : ticketStatus.toLowerCase() === 'closed' ? (
                            <button
                                onClick={handleReopenTicket}
                                className="flex items-center gap-2 px-6 py-2.5 border border-green-600 rounded-lg text-[14px] font-bold text-green-600 hover:bg-green-50 transition-all active:scale-95"
                            >
                                <CornerUpLeft size={16} />
                                Reopen Ticket
                            </button>
                        ) : (
                            <button
                                onClick={() => openReplyModal()}
                                className="flex items-center gap-2 px-6 py-2.5 border border-gray-900 rounded-lg text-[14px] font-bold text-gray-900 hover:bg-gray-50 transition-all active:scale-95"
                            >
                                <Mail size={16} />
                                Reply {activeTab.startsWith('vendor') ? 'to Vendor' : ''}
                            </button>
                        )}
                    </div>
                </div>

                <TicketInfoSidebar
                    ticket={ticket}
                    priority={confirmedPriority || ticket.priority}
                    circuit={confirmedCircuit}
                    status={ticketStatus}
                    closedAt={closedAt}
                    activeTab={activeTab}
                    vendorEmail={sidebarVendorEmail}
                    vendorName={vendorName}
                    onTimeZoneChangeActive={(zone) => setGlobalTimeZone(zone)}
                    onPriorityChange={handlePriorityChange}
                    isUpdatingPriority={isUpdatingPriority}
                    onStatusChange={handleStatusChange}
                    isUpdatingStatus={isUpdatingStatus}
                />
            </div>

            {showCircuitModal && (
                <div className="fixed inset-0 z-[100] flex items-center justify-center p-6 bg-[#0F172A]/20 backdrop-blur-[6px] animate-in fade-in duration-500">
                    <div className="bg-white rounded-[32px] w-full max-w-[480px] shadow-[0_32px_128px_-12px_rgba(15,23,42,0.25)] border border-gray-100/50 animate-in zoom-in-95 duration-300 relative">
                        <button
                            onClick={onBack}
                            className="absolute top-6 right-6 p-2 text-gray-400 hover:text-gray-900 hover:bg-gray-50 rounded-full transition-all active:scale-90 z-20"
                        >
                            <X size={20} />
                        </button>

                        <div className="p-10 pb-12">
                            <h3 className="text-[24px] font-bold text-gray-900 mb-2 tracking-tight">Select circuit id</h3>
                            <p className="text-[14px] text-gray-500 mb-8 break-words leading-relaxed">{ticket.header}</p>

                            <div className="grid grid-cols-2 gap-4 mb-10">
                                {/* Circuit Dropdown */}
                                <div className="relative group flex flex-col">
                                    <label className="block text-[11px] font-bold text-gray-400 uppercase tracking-wider mb-2 px-1">Circuit ID</label>
                                    <button
                                        onClick={() => setOpenDropdown(openDropdown === 'circuit' ? null : 'circuit')}
                                        className={`w-full min-h-[56px] py-3 border rounded-2xl px-4 flex items-center justify-between transition-all active:scale-[0.98] ${openDropdown === 'circuit' ? 'bg-white border-[#0F172A] ring-4 ring-[#0F172A]/5' : 'bg-gray-50/50 border-gray-100 hover:border-gray-200'}`}
                                    >
                                        <span className={`text-[14px] font-bold flex-1 text-left break-all pr-3 ${selectedCircuit ? 'text-gray-900' : 'text-gray-400'}`}>
                                            {selectedCircuit || 'Select id'}
                                        </span>
                                        <ChevronDown size={18} className={`text-gray-400 flex-shrink-0 transition-transform duration-300 ${openDropdown === 'circuit' ? 'rotate-180 text-gray-900' : ''}`} />
                                    </button>

                                    {openDropdown === 'circuit' && (
                                        <>
                                            <div className="fixed inset-0 z-[110]" onClick={() => setOpenDropdown(null)} />
                                            <div className="absolute left-0 right-0 mt-2 bg-white border border-gray-100 rounded-2xl shadow-[0_20px_60px_-12px_rgba(15,23,42,0.15)] z-[120] max-h-[320px] overflow-y-auto scrollbar-hide animate-in slide-in-from-top-2 duration-300">
                                                <div className="p-1.5">
                                                    {dynamicCircuitOptions.length > 0 ? dynamicCircuitOptions.map((opt) => (
                                                        <button
                                                            key={opt}
                                                            onClick={() => { setSelectedCircuit(opt); setOpenDropdown(null); }}
                                                            className={`w-full px-3.5 py-3 text-left text-[13px] font-semibold rounded-xl transition-all flex items-center justify-between mb-0.5 last:mb-0 gap-2 ${selectedCircuit === opt ? 'bg-gray-50 text-gray-900' : 'text-gray-600 hover:bg-gray-50/80 hover:text-gray-900'}`}
                                                        >
                                                            <span className="break-all">{opt}</span>
                                                            {selectedCircuit === opt && <div className="w-1.5 h-1.5 flex-shrink-0 rounded-full bg-gray-900" />}
                                                        </button>
                                                    )) : (
                                                        <div className="px-3.5 py-3 text-left text-[13px] font-medium text-gray-400">No circuits found</div>
                                                    )}
                                                    <div className="my-1.5 border-t border-gray-50" />
                                                    <button
                                                        onClick={() => { setSelectedCircuit('SPAM'); setOpenDropdown(null); }}
                                                        className={`w-full px-3.5 py-3 text-left text-[13px] font-bold rounded-xl transition-all ${selectedCircuit === 'SPAM' ? 'bg-red-50 text-red-600' : 'text-red-500 hover:bg-red-50'}`}
                                                    >
                                                        REPORT SPAM
                                                    </button>
                                                </div>
                                            </div>
                                        </>
                                    )}
                                </div>

                                {/* Priority Dropdown */}
                                <div className="relative group">
                                    <label className="block text-[11px] font-bold text-gray-400 uppercase tracking-wider mb-2 px-1">Priority</label>
                                    <button
                                        onClick={() => setOpenDropdown(openDropdown === 'priority' ? null : 'priority')}
                                        className={`w-full h-[56px] border rounded-2xl px-4 flex items-center justify-between transition-all active:scale-[0.98] ${openDropdown === 'priority' ? 'bg-white border-[#0F172A] ring-4 ring-[#0F172A]/5' : 'bg-gray-50/50 border-gray-100 hover:border-gray-200'}`}
                                    >
                                        <div className="flex items-center gap-2.5 truncate">
                                            {selectedPriority && (
                                                <PriorityIcon
                                                    bars={priorityOptions.find(o => o.label === selectedPriority)?.bars || []}
                                                    type={selectedPriority as any}
                                                />
                                            )}
                                            <span className={`text-[14px] font-bold truncate ${selectedPriority ? 'text-gray-900' : 'text-gray-400'}`}>
                                                {selectedPriority || 'Set'}
                                            </span>
                                        </div>
                                        <ChevronDown size={18} className={`text-gray-400 transition-transform duration-300 flex-shrink-0 ${openDropdown === 'priority' ? 'rotate-180 text-gray-900' : ''}`} />
                                    </button>

                                    {openDropdown === 'priority' && (
                                        <>
                                            <div className="fixed inset-0 z-[110]" onClick={() => setOpenDropdown(null)} />
                                            <div className="absolute left-0 right-0 mt-2 bg-white border border-gray-100 rounded-2xl shadow-[0_20px_60px_-12px_rgba(15,23,42,0.15)] z-[120] animate-in slide-in-from-top-2 duration-300">
                                                <div className="p-1.5">
                                                    {priorityOptions.map((opt) => (
                                                        <button
                                                            key={opt.label}
                                                            onClick={() => { setSelectedPriority(opt.label); setOpenDropdown(null); }}
                                                            className={`w-full px-3.5 py-3 text-left text-[13.5px] font-bold rounded-xl flex items-center justify-between mb-0.5 last:mb-0 transition-all ${selectedPriority === opt.label ? 'bg-gray-50 text-gray-900' : 'text-gray-600 hover:bg-gray-50/80 hover:text-gray-900'}`}
                                                        >
                                                            <div className="flex items-center gap-3">
                                                                <PriorityIcon bars={opt.bars} type={opt.label as any} />
                                                                {opt.label}
                                                            </div>
                                                            {selectedPriority === opt.label && <div className="w-1.5 h-1.5 rounded-full bg-gray-900" />}
                                                        </button>
                                                    ))}
                                                </div>
                                            </div>
                                        </>
                                    )}
                                </div>
                            </div>

                            <button
                                onClick={handleConfirm}
                                disabled={!selectedPriority}
                                className={`w-full h-[56px] bg-[#0F172A] text-white font-bold rounded-2xl text-[15px] shadow-[0_8px_32px_rgba(15,23,42,0.2)] transition-all active:scale-[0.97] ${!selectedPriority ? 'opacity-20 cursor-not-allowed grayscale' : 'hover:bg-[#1E293B] hover:-translate-y-0.5 hover:shadow-[0_12px_40px_rgba(15,23,42,0.3)]'}`}
                            >
                                Confirm and Continue
                            </button>
                        </div>
                    </div>
                </div>
            )}
            {/* Email Modal */}
            {showEmailModal && (
                <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 sm:p-6 bg-slate-950/40 backdrop-blur-sm animate-in fade-in duration-200">
                    <div className="bg-white rounded-2xl w-full max-w-[960px] max-h-[92vh] shadow-[0_24px_80px_-16px_rgba(15,23,42,0.22)] border border-slate-200/90 animate-in zoom-in-95 duration-200 flex flex-col overflow-hidden">
                        {/* Modal Header */}
                        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-white flex-shrink-0">
                            <div className="flex items-center gap-3">
                                <div className="w-9 h-9 bg-orange-50 border border-orange-200/80 rounded-xl flex items-center justify-center text-orange-600 shadow-2xs flex-shrink-0">
                                    <Mail size={18} />
                                </div>
                                <div>
                                    <div className="flex items-center gap-2">
                                        <h3 className="text-[16px] font-bold text-slate-900 leading-tight">Send Email</h3>
                                        <span className="text-[11px] font-mono font-semibold px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 border border-slate-200/70">
                                            {ticket.ticketId ? (ticket.ticketId.startsWith('#') ? ticket.ticketId : `#${ticket.ticketId}`) : ''}
                                        </span>
                                    </div>
                                    <p className="text-[12px] text-slate-500 font-medium flex items-center gap-1.5 mt-0.5">
                                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse flex-shrink-0" />
                                        Communicating with <span className="font-semibold text-slate-700">{activeTab.startsWith('vendor') ? 'Vendor' : 'Client'}</span>
                                    </p>
                                </div>
                            </div>
                            <button
                                onClick={() => setShowEmailModal(false)}
                                className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-xl transition-all"
                                title="Close (Esc)"
                            >
                                <X size={18} />
                            </button>
                        </div>

                        {/* Modal Body */}
                        <div className="p-6 space-y-4 overflow-y-auto flex-1">
                            {/* Email Fields */}
                            <div className="space-y-2.5">
                                <div className="flex items-center gap-3 px-4 py-2 bg-slate-50/70 border border-slate-200/90 rounded-xl group focus-within:ring-2 focus-within:ring-orange-100 focus-within:border-orange-400 focus-within:bg-white transition-all min-h-[46px]">
                                    <span className="text-[11.5px] font-bold text-slate-400 uppercase tracking-wider w-14 flex-shrink-0 font-mono">From</span>
                                    <input
                                        type="email"
                                        value={emailForm.from}
                                        onChange={(e) => setEmailForm(prev => ({ ...prev, from: e.target.value }))}
                                        className="flex-1 bg-transparent border-none focus:ring-0 text-[13.5px] font-semibold text-slate-900 placeholder:text-slate-300 p-0 outline-none"
                                    />
                                </div>

                                <EmailRecipientAutocomplete
                                    label="To"
                                    recipients={emailForm.to}
                                    onAddRecipient={(email) => addRecipient('to', email)}
                                    onRemoveRecipient={(idx) => removeRecipient('to', idx)}
                                    placeholder={emailForm.to.length === 0 ? "Add recipients..." : ""}
                                    rightElement={
                                        <button
                                            type="button"
                                            onClick={() => setShowCc(!showCc)}
                                            className={`px-2.5 py-1 rounded-lg transition-all flex items-center gap-1.5 flex-shrink-0 text-[12px] font-semibold ${
                                                showCc
                                                    ? 'bg-orange-100 text-orange-700 hover:bg-orange-200 border border-orange-200'
                                                    : 'text-slate-500 hover:text-slate-800 hover:bg-slate-100 border border-transparent'
                                            }`}
                                            title={showCc ? "Hide Cc/Bcc" : "Add Cc/Bcc"}
                                        >
                                            {showCc ? <Minus size={13} /> : <Plus size={13} />}
                                            <span>Cc / Bcc</span>
                                        </button>
                                    }
                                />

                                {showCc && (
                                    <>
                                        <div className="animate-in slide-in-from-top-2 duration-200">
                                            <EmailRecipientAutocomplete
                                                label="Cc"
                                                recipients={emailForm.cc}
                                                onAddRecipient={(email) => addRecipient('cc', email)}
                                                onRemoveRecipient={(idx) => removeRecipient('cc', idx)}
                                                placeholder="Cc recipients..."
                                            />
                                        </div>

                                        <div className="animate-in slide-in-from-top-2 duration-200">
                                            <EmailRecipientAutocomplete
                                                label="Bcc"
                                                recipients={emailForm.bcc}
                                                onAddRecipient={(email) => addRecipient('bcc', email)}
                                                onRemoveRecipient={(idx) => removeRecipient('bcc', idx)}
                                                placeholder="Bcc recipients..."
                                            />
                                        </div>
                                    </>
                                )}

                                <div
                                    className="flex items-center gap-3 px-4 py-2 bg-slate-100/70 border border-slate-200/90 rounded-xl select-none cursor-not-allowed transition-all min-h-[46px]"
                                    title="Subject is locked to preserve email thread integrity"
                                >
                                    <span className="text-[11.5px] font-bold text-slate-400 uppercase tracking-wider w-14 flex-shrink-0 font-mono">Subject</span>
                                    <input
                                        type="text"
                                        readOnly
                                        disabled
                                        tabIndex={-1}
                                        value={getLockedSubject(activeTab)}
                                        className="flex-1 bg-transparent border-none focus:ring-0 text-[13.5px] font-semibold text-slate-800 cursor-not-allowed select-all outline-none p-0 truncate"
                                    />
                                    <div
                                        className="flex items-center gap-1.5 px-2 py-0.5 bg-slate-200/80 text-slate-600 rounded-md text-[11px] font-semibold tracking-wide flex-shrink-0 border border-slate-300/60"
                                        title="Subject cannot be changed mid-conversation"
                                    >
                                        <Lock size={11} className="text-slate-500" />
                                        <span>Locked</span>
                                    </div>
                                </div>
                            </div>

                            {/* Outlook-Grade Rich Mail Composer & Attachments Container */}
                            <div className="flex flex-col bg-white border border-slate-200/90 rounded-xl overflow-hidden shadow-2xs focus-within:border-slate-300 transition-colors">
                                <RichMailComposer
                                    valueHtml={replyHtml}
                                    onChange={(html, plainText) => {
                                        setReplyHtml(html);
                                        setReplyText(plainText);
                                    }}
                                    placeholder="Type your message here... (You can paste tables directly from Outlook, Excel, or Word)"
                                    signatureHtml={signatureHtml}
                                    minHeight="260px"
                                    autoFocus
                                    className="border-none rounded-none shadow-none"
                                />

                                <input
                                    type="file"
                                    ref={fileInputRef}
                                    onChange={handleFileChange}
                                    className="hidden"
                                    multiple
                                />

                                <div className="flex items-center justify-between px-4 py-2.5 bg-slate-50/80 border-t border-slate-200/80 flex-shrink-0">
                                    <button
                                        type="button"
                                        onClick={() => fileInputRef.current?.click()}
                                        className="px-3 py-1.5 text-slate-700 hover:text-orange-600 hover:bg-white rounded-lg transition-all flex items-center gap-2 border border-slate-200 bg-white/90 shadow-2xs text-[12px] font-semibold"
                                        title="Attach files (Max 20MB per file, up to 10 files)"
                                    >
                                        <Paperclip size={14} />
                                        <span>Attach files</span>
                                        <span className="text-[11px] text-slate-400 font-normal">(Max 20MB)</span>
                                        {attachments.length > 0 && <span className="text-[11px] font-bold text-orange-600 bg-orange-50 border border-orange-200 px-1.5 py-0.2 rounded-full">{attachments.length}/10</span>}
                                    </button>

                                    <span className="text-[11px] text-slate-400 hidden sm:inline">
                                        Supports rich text, inline images, and direct table copy-paste from Excel/Word
                                    </span>
                                </div>
                            </div>

                            {/* Attachment Pills */}
                            {attachments.length > 0 && (
                                <div className="flex flex-wrap gap-2 pt-1">
                                    {attachments.map((file, i) => (
                                        <div key={i} className="flex items-center gap-2 px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl shadow-2xs">
                                            <Paperclip size={12} className="text-slate-400" />
                                            <span className="text-[11.5px] font-medium text-slate-700 truncate max-w-[240px] font-mono">{file.name}</span>
                                            <span className="text-[10px] text-slate-400 font-medium">({formatFileSize(file.size)})</span>
                                            <button 
                                                type="button"
                                                onClick={() => removeAttachment(i)} 
                                                className="text-slate-400 hover:text-rose-600 p-0.5 rounded hover:bg-rose-50 transition-colors ml-1"
                                                title="Remove file"
                                            >
                                                <X size={12} />
                                            </button>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>

                        {/* Modal Footer */}
                        <div className="px-6 py-3.5 bg-slate-50/80 border-t border-slate-100 flex items-center justify-between flex-shrink-0">
                            {/* Left: Signatures Dropdown */}
                            <div className="relative">
                                <button
                                    id="signature-picker-btn"
                                    onClick={() => setShowSigDropdown(v => !v)}
                                    className="flex items-center gap-2 px-3 py-2 text-[12.5px] font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200/90 rounded-xl shadow-2xs transition-all"
                                    title="Insert signature"
                                >
                                    <PenLine size={14} className="text-slate-500" />
                                    <span className="max-w-[180px] truncate">
                                        {activeSignatureId
                                            ? (signatures.find(s => s.id === activeSignatureId)?.name || 'Signature')
                                            : 'Signatures'}
                                    </span>
                                    <ChevronDown size={13} className="text-slate-400 flex-shrink-0" />
                                </button>

                                {showSigDropdown && (
                                    <>
                                        <div className="fixed inset-0 z-[220]" onClick={() => setShowSigDropdown(false)} />
                                        <div className="absolute left-0 bottom-full mb-2 bg-white border border-slate-200/90 rounded-2xl shadow-[0_20px_60px_-8px_rgba(15,23,42,0.18)] z-[230] min-w-[240px] py-1.5 animate-in fade-in slide-in-from-bottom-2 duration-150">
                                            {signatures.length > 0 ? (
                                                <>
                                                    {signatures.map(sig => (
                                                        <button
                                                            key={sig.id}
                                                            onClick={() => { applySignature(sig); setShowSigDropdown(false); }}
                                                            className="w-full text-left px-4 py-2 text-[12.5px] font-semibold text-slate-700 hover:bg-slate-50 transition-all flex items-center justify-between gap-3"
                                                        >
                                                            <span className="truncate">{sig.name}</span>
                                                            {activeSignatureId === sig.id && (
                                                                <div className="w-1.5 h-1.5 rounded-full bg-orange-500 flex-shrink-0" />
                                                            )}
                                                        </button>
                                                    ))}
                                                    <button
                                                        onClick={() => { applySignature(null); setShowSigDropdown(false); }}
                                                        className="w-full text-left px-4 py-2 text-[12.5px] font-semibold text-slate-400 hover:bg-slate-50 transition-all"
                                                    >
                                                        (No signature)
                                                    </button>
                                                    <div className="h-px bg-slate-100 mx-3 my-1" />
                                                </>
                                            ) : (
                                                <p className="px-4 py-2 text-[12px] text-slate-400">No signatures yet</p>
                                            )}
                                            <button
                                                onClick={() => {
                                                    setShowSigDropdown(false);
                                                    setShowSignatureModal(true);
                                                }}
                                                className="w-full text-left px-4 py-2 text-[12.5px] font-bold text-orange-600 hover:bg-orange-50 transition-all flex items-center gap-2"
                                            >
                                                <PenLine size={13} />
                                                Manage Signatures...
                                            </button>
                                        </div>
                                    </>
                                )}
                            </div>

                            {/* Right: Discard & Send Button */}
                            <div className="flex items-center gap-3">
                                <button
                                    onClick={() => setShowEmailModal(false)}
                                    className="px-4 py-2 text-[13px] font-semibold text-slate-600 hover:text-slate-900 hover:bg-slate-200/60 rounded-xl transition-all"
                                >
                                    Discard
                                </button>
                                <button
                                    onClick={handleSendReply}
                                    disabled={(!replyHtml.trim() && !replyText.trim() && !signatureHtml && attachments.length === 0) || isSending || !(emailForm.subject.trim() || getLockedSubject(activeTab))}
                                    className="flex items-center gap-2 px-6 py-2.5 bg-orange-600 hover:bg-orange-500 active:bg-orange-700 text-white rounded-xl text-[13.5px] font-bold transition-all active:scale-[0.99] shadow-xs hover:shadow-md disabled:opacity-50 disabled:grayscale disabled:cursor-not-allowed group"
                                >
                                    <span>{isSending ? 'Sending...' : 'Send Message'}</span>
                                    {!isSending && <Send size={15} className="group-hover:translate-x-0.5 transition-transform" />}
                                </button>
                            </div>
                        </div>

                    </div>
                </div>
            )}

            {/* Signature Management Modal */}
            {showSignatureModal && (
                <div className="fixed inset-0 z-[250] flex items-center justify-center bg-[#0F172A]/20 backdrop-blur-[6px] animate-in fade-in duration-500">
                    <div className="bg-white rounded-[32px] w-full max-w-[900px] h-[85vh] shadow-[0_32px_128px_-12px_rgba(15,23,42,0.25)] border border-gray-100/50 animate-in zoom-in-95 duration-300 relative overflow-hidden flex flex-col">
                        <button
                            onClick={() => {
                                setShowSignatureModal(false);
                                // Refresh signatures when closing modal
                                if (user?.id) {
                                    signatureService.getSignatures(user.id).then(sigs => {
                                        setSignatures(sigs);
                                    }).catch(() => { });
                                }
                            }}
                            className="absolute top-6 right-6 p-2 text-gray-400 hover:text-gray-900 hover:bg-gray-50 rounded-full transition-all z-10"
                        >
                            <X size={20} />
                        </button>
                        <SignaturesPage />
                    </div>
                </div>
            )}

            <DeleteConfirmModal
                isOpen={showDeleteModal}
                title="Delete Ticket"
                itemName={`${ticket.ticketId} - ${ticket.header}`}
                itemType="Ticket"
                isLoading={isDeleting}
                onConfirm={handleDeleteTicket}
                onClose={() => setShowDeleteModal(false)}
            />
        </div>
    );
};
