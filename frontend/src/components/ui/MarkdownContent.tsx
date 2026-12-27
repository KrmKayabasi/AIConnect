import { Experiment } from '../studio/Experiment';
import ReactMarkdown, { type Components, type ExtraProps } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { isAllowedImageUrl, isAllowedLinkUrl, safeMarkdownUrl } from './markdownUrl';

type AnchorProps = React.JSX.IntrinsicElements['a'] & ExtraProps;
type ImageProps = React.JSX.IntrinsicElements['img'] & ExtraProps;
type PreProps = React.JSX.IntrinsicElements['pre'] & ExtraProps;
type TableProps = React.JSX.IntrinsicElements['table'] & ExtraProps;

function MarkdownLink({ href, children, node: _node, ...rest }: AnchorProps) {
  void _node;
  const safeHref = isAllowedLinkUrl(href);
  if (!safeHref) {
    return <span className="aic-md-blocked-link">{children}</span>;
  }
  if (safeHref.startsWith('mailto:')) {
    return (
      <a href={safeHref} {...rest}>
        {children}
      </a>
    );
  }
  return (
    <a href={safeHref} target="_blank" rel="noopener noreferrer" {...rest}>
      {children}
    </a>
  );
}

function MarkdownImage({ src, alt, node: _node, ...rest }: ImageProps) {
  void _node;
  // `blob:` can only come from `imageUrls`; one written in the text is already dropped.
  const safeSrc = src?.startsWith('blob:') ? src : isAllowedImageUrl(src);
  if (!safeSrc) {
    return alt ? <span className="aic-md-blocked-image">{alt}</span> : null;
  }
  return <img src={safeSrc} alt={alt ?? ''} loading="lazy" className="aic-md-img" {...rest} />;
}

function MarkdownPre({ children, node: _node, ...rest }: PreProps) {
  void _node;
  return (
    <div className="aic-md-pre-wrap">
      <pre {...rest}>{children}</pre>
    </div>
  );
}

function MarkdownTable({ children, node: _node, ...rest }: TableProps) {
  void _node;
  return (
    <Experiment node={_node}>
      <div className="aic-md-table-wrap">
        <table className="aic-md-table" {...rest}>
          {children}
        </table>
      </div>
    </Experiment>
  );
}

const MARKDOWN_COMPONENTS: Components = {
  a: MarkdownLink,
  img: MarkdownImage,
  pre: MarkdownPre,
  table: MarkdownTable,
};

const REMARK_PLUGINS = [remarkGfm];

export interface MarkdownContentProps {
  content: string;
  className?: string;
  emptyPlaceholder?: string;
  /**
   * Where to load images whose target is not a web address: uploads are written as
   * `media:<id>` and the API sends a time-limited URL for each (NFR-05).
   */
  imageUrls?: Readonly<Record<string, string>>;
}

/**
 * Shared safe Markdown renderer (NFR-04, FR-23) used by both editor live preview and
 * published article / issue views. Skips raw HTML (no `rehype-raw`) and restricts link
 * targets to `http`, `https`, and `mailto` (`http`/`https` for images).
 */
export function MarkdownContent({
  content,
  className,
  emptyPlaceholder,
  imageUrls,
}: MarkdownContentProps) {
  const classes = ['aic-markdown', className ?? ''].filter(Boolean).join(' ');

  if (content.trim().length === 0 && emptyPlaceholder) {
    return (
      <div className={classes}>
        <p className="aic-markdown-empty">{emptyPlaceholder}</p>
      </div>
    );
  }

  return (
    <div className={classes}>
      <ReactMarkdown
        skipHtml
        remarkPlugins={REMARK_PLUGINS}
        urlTransform={(url, key, node) =>
          (key === 'src' && imageUrls?.[url.toLowerCase()]) || safeMarkdownUrl(url, key, node)
        }
        components={MARKDOWN_COMPONENTS}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
