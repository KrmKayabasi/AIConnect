import type { CSSProperties, ComponentType } from 'react';
import { ArrowLeft } from 'runeicons-react/icons/ArrowLeft';
import { Bookmark } from 'runeicons-react/icons/Bookmark';
import { ChartBar } from 'runeicons-react/icons/ChartBar';
import { Check } from 'runeicons-react/icons/Check';
import { ChevronLeft } from 'runeicons-react/icons/ChevronLeft';
import { ChevronRight } from 'runeicons-react/icons/ChevronRight';
import { CircleDot } from 'runeicons-react/icons/CircleDot';
import { CircleUser } from 'runeicons-react/icons/CircleUser';
import { FileText } from 'runeicons-react/icons/FileText';
import { Heart } from 'runeicons-react/icons/Heart';
import { House } from 'runeicons-react/icons/House';
import { Image } from 'runeicons-react/icons/Image';
import { Info } from 'runeicons-react/icons/Info';
import { Lock } from 'runeicons-react/icons/Lock';
import { LogOut } from 'runeicons-react/icons/LogOut';
import { Menu } from 'runeicons-react/icons/Menu';
import { MessageCircle } from 'runeicons-react/icons/MessageCircle';
import { MessageSquareText } from 'runeicons-react/icons/MessageSquareText';
import { Pencil } from 'runeicons-react/icons/Pencil';
import { Plus } from 'runeicons-react/icons/Plus';
import { Repeat } from 'runeicons-react/icons/Repeat';
import { Search } from 'runeicons-react/icons/Search';
import { Settings } from 'runeicons-react/icons/Settings';
import { Share2 } from 'runeicons-react/icons/Share2';
import { Sparkles } from 'runeicons-react/icons/Sparkles';
import { SquareCheck } from 'runeicons-react/icons/SquareCheck';
import { Star } from 'runeicons-react/icons/Star';
import { Tag } from 'runeicons-react/icons/Tag';
import { Trash2 } from 'runeicons-react/icons/Trash2';
import { TriangleAlert } from 'runeicons-react/icons/TriangleAlert';
import { Users } from 'runeicons-react/icons/Users';
import { Video } from 'runeicons-react/icons/Video';
import { X } from 'runeicons-react/icons/X';

// App icons, drawn from Rune Icons (runeicons-react, "normal" style: 24px grid, 2px stroke,
// `currentColor`, so the parent controls color through CSS). Each glyph is imported from its own
// module so only the icons below reach the bundle.
//
// Rune components only take `size`, so every icon renders inside `.aic-icon`, a span that hides
// it from assistive tech and carries the class, the filled state and the stroke width
// (see styles/components/_icon.scss).
export interface IconProps {
  /** Width and height in px. */
  size?: number;
  /** Fills the outline with the current color (liked heart, saved bookmark). */
  filled?: boolean;
  /** Overrides the 2px stroke, in 24px-grid units. */
  strokeWidth?: number;
  className?: string;
  style?: CSSProperties;
}

type Glyph = ComponentType<{ size?: number }>;

function createIcon(Glyph: Glyph, defaultSize: number, displayName: string) {
  function Icon({ size = defaultSize, filled = false, strokeWidth, className, style }: IconProps) {
    const classes = ['aic-icon', filled ? 'is-filled' : '', className ?? ''].filter(Boolean);
    const strokeStyle =
      strokeWidth === undefined
        ? style
        : ({ ...style, '--aic-icon-stroke': strokeWidth } as CSSProperties);
    return (
      <span className={classes.join(' ')} style={strokeStyle} aria-hidden="true">
        <Glyph size={size} />
      </span>
    );
  }
  Icon.displayName = displayName;
  return Icon;
}

// Rune Icons has no horizontal ellipsis; this one is drawn on the same grid and stroke as its
// grip icons so it sits with the rest of the set.
function Ellipsis({ size = 24 }: { size?: number }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width={size} height={size} viewBox="0 0 24 24">
      <g fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
        <circle cx="5" cy="12" r="1" />
        <circle cx="12" cy="12" r="1" />
        <circle cx="19" cy="12" r="1" />
      </g>
    </svg>
  );
}

// Post actions
export const ReplyIcon = createIcon(MessageCircle, 18, 'ReplyIcon');
export const RepostIcon = createIcon(Repeat, 18, 'RepostIcon');
export const HeartIcon = createIcon(Heart, 18, 'HeartIcon');
export const ViewsIcon = createIcon(ChartBar, 18, 'ViewsIcon');
export const BookmarkIcon = createIcon(Bookmark, 18, 'BookmarkIcon');
export const ShareIcon = createIcon(Share2, 16, 'ShareIcon');
export const MoreIcon = createIcon(Ellipsis, 18, 'MoreIcon');

// Actions and status
export const EditIcon = createIcon(Pencil, 14, 'EditIcon');
export const TrashIcon = createIcon(Trash2, 14, 'TrashIcon');
export const CheckIcon = createIcon(Check, 15, 'CheckIcon');
export const PlusIcon = createIcon(Plus, 15, 'PlusIcon');
export const CloseIcon = createIcon(X, 12, 'CloseIcon');
export const LockIcon = createIcon(Lock, 12, 'LockIcon');
export const BackIcon = createIcon(ArrowLeft, 14, 'BackIcon');
export const ChevronLeftIcon = createIcon(ChevronLeft, 16, 'ChevronLeftIcon');
export const ChevronRightIcon = createIcon(ChevronRight, 16, 'ChevronRightIcon');
export const SearchIcon = createIcon(Search, 17, 'SearchIcon');
export const MenuIcon = createIcon(Menu, 22, 'MenuIcon');
export const SparkleIcon = createIcon(Sparkles, 14, 'SparkleIcon');
export const InfoIcon = createIcon(Info, 16, 'InfoIcon');
export const AlertIcon = createIcon(TriangleAlert, 20, 'AlertIcon');

// Media and composer
export const TextIcon = createIcon(MessageSquareText, 17, 'TextIcon');
export const ImageIcon = createIcon(Image, 17, 'ImageIcon');
export const VideoIcon = createIcon(Video, 17, 'VideoIcon');

// Navigation
export const HomeIcon = createIcon(House, 20, 'HomeIcon');
export const ArticleIcon = createIcon(FileText, 20, 'ArticleIcon');
export const IssueIcon = createIcon(CircleDot, 20, 'IssueIcon');
export const CommunityIcon = createIcon(Users, 20, 'CommunityIcon');
export const RecommendationIcon = createIcon(Star, 20, 'RecommendationIcon');
export const ProfileIcon = createIcon(CircleUser, 20, 'ProfileIcon');
export const ReviewIcon = createIcon(SquareCheck, 20, 'ReviewIcon');
export const TagIcon = createIcon(Tag, 20, 'TagIcon');
export const SettingsIcon = createIcon(Settings, 20, 'SettingsIcon');
export const LogOutIcon = createIcon(LogOut, 20, 'LogOutIcon');
