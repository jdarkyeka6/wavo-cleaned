import { useChatFileUrl } from './lib/chatFileUrl.js'

// <img>/<a> that work with private chat attachments.
export function ChatImage({ src, alt = '', ...rest }) {
  const url = useChatFileUrl(src)
  if (!url) return <span className="chat-media-placeholder" aria-label={alt}>{url === null ? 'Image unavailable' : ''}</span>
  return <img src={url} alt={alt} {...rest} />
}

export function ChatFileAnchor({ href, children, ...rest }) {
  const url = useChatFileUrl(href)
  return <a href={url || undefined} aria-disabled={!url} {...rest}>{children}</a>
}
