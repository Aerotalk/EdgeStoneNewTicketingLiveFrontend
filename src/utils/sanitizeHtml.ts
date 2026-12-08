import DOMPurify from 'dompurify';

const SAFE_IMAGE_DATA_URL = /^data:image\/(?:png|jpeg|jpg|gif|webp);base64,[a-z0-9+/=\s]+$/i;
const SAFE_HREF_PROTOCOL = /^(?:https?:|mailto:|\/|#)/i;
const SAFE_SRC_PROTOCOL = /^(?:https?:|cid:|\/)/i;

let hooksRegistered = false;

const ensureDomPurifyHooks = () => {
    if (hooksRegistered) return;
    hooksRegistered = true;

    DOMPurify.addHook('uponSanitizeAttribute', (node, data) => {
        const attrName = (data.attrName || '').toLowerCase();
        const attrValue = (data.attrValue || '').trim();

        if (attrName === 'href') {
            if (attrValue && !SAFE_HREF_PROTOCOL.test(attrValue)) {
                data.keepAttr = false;
            }
        }

        if (attrName === 'src') {
            if (attrValue && !SAFE_SRC_PROTOCOL.test(attrValue) && !SAFE_IMAGE_DATA_URL.test(attrValue)) {
                data.keepAttr = false;
            }
        }

        if (attrName === 'style' && attrValue) {
            if (/(?:expression\s*\(|javascript:|vbscript:|behavior\s*:|-moz-binding|url\s*\()/i.test(attrValue)) {
                data.keepAttr = false;
            }
        }

        if (attrName === 'target' && node.tagName === 'A') {
            if (attrValue === '_blank') {
                node.setAttribute('rel', 'noopener noreferrer');
            }
        }
    });
};

const BASE_ALLOWED_TAGS = [
    'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'caption', 'colgroup', 'col',
    'p', 'br', 'div', 'span', 'hr', 'blockquote', 'pre', 'code',
    'b', 'strong', 'i', 'em', 'u', 's', 'strike', 'del', 'sub', 'sup', 'font',
    'ul', 'ol', 'li',
    'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
    'a', 'img'
];

const BASE_ALLOWED_ATTR = [
    'class', 'style', 'align', 'valign',
    'colspan', 'rowspan', 'width', 'height', 'cellpadding', 'cellspacing', 'border',
    'href', 'target', 'rel', 'title',
    'src', 'alt',
    'color', 'face', 'size'
];

const FORBID_TAGS = [
    'script', 'style', 'iframe', 'frame', 'frameset', 'object', 'embed',
    'applet', 'svg', 'math', 'form', 'input', 'button', 'textarea', 'select',
    'option', 'link', 'meta', 'base', 'noscript', 'template', 'audio', 'video'
];

const FORBID_ATTR = [
    'onerror', 'onload', 'onclick', 'onmouseover', 'onfocus', 'onblur',
    'onsubmit', 'onchange', 'oninput', 'srcdoc', 'formaction', 'xlink:href'
];

export const sanitizeEmailHtml = (dirtyHtml: string): string => {
    if (!dirtyHtml) return '';
    ensureDomPurifyHooks();
    return DOMPurify.sanitize(dirtyHtml, {
        ALLOWED_TAGS: BASE_ALLOWED_TAGS,
        ALLOWED_ATTR: BASE_ALLOWED_ATTR,
        FORBID_TAGS,
        FORBID_ATTR,
        ALLOW_DATA_ATTR: false,
        ALLOW_UNKNOWN_PROTOCOLS: false
    });
};

export const sanitizeSignatureHtml = (dirtyHtml: string): string => {
    return sanitizeEmailHtml(dirtyHtml);
};

export const isSafeLinkUrl = (url: string): boolean => {
    const trimmed = (url || '').trim();
    return /^(?:https?:\/\/|mailto:)/i.test(trimmed);
};

export const isSafeImageUrl = (url: string): boolean => {
    const trimmed = (url || '').trim();
    return SAFE_SRC_PROTOCOL.test(trimmed) || SAFE_IMAGE_DATA_URL.test(trimmed);
};
