import { findProfileAvatar, profileAvatars, type ProfileAvatarId } from "@/lib/profile-avatars";

const hairstyles: Record<ProfileAvatarId, { front: string; back?: string }> = {
  "retrato-1": {
    front: "M19 32c-3-6-3-15 3-19 5-4 10-4 14-3 8 1 12 6 11 14l-3 8-3-8c-5 0-10-3-13-6-2 4-5 7-8 8z",
  },
  "retrato-2": {
    front: "M19 33c-2-2-3-5-2-8-4-2-4-8 0-10 0-4 5-7 9-5 2-4 8-5 11-1 4-2 9 1 9 5 5 1 7 7 3 10 0 4-2 7-4 8l-3-9c-2 1-5 0-6-2-3 2-7 2-9 0-1 3-4 4-7 4z",
  },
  "retrato-3": {
    back: "M13 45c4-4 3-12 3-20 0-11 6-16 16-16s16 6 16 16c0 9 0 17 4 22-7 4-14 3-20 1-7 2-13 3-19-3z",
    front: "M17 33v-8c0-10 6-16 15-16 8 0 15 6 15 15v10l-4-7c-7-1-12-5-15-10-1 6-5 10-9 12z",
  },
  "retrato-4": {
    front: "M19 32c-3-3-4-8-2-12-2-3-1-7 2-9 5 3 8-1 12-2 7-2 14 1 16 8 2 5 0 11-3 15l-2-9c-5 1-10-1-13-4-1 4-5 6-9 6z",
  },
  "retrato-5": {
    back: "M24 14c-4-6 1-12 7-12s11 6 7 12z",
    front: "M19 32c-4-6-3-14 2-18 5-5 16-6 22 0 5 4 6 12 2 18l-3-9c-4-1-8-4-10-7-3 4-7 6-11 8z",
  },
};

export function ProfileAvatar({ id, size }: { id: ProfileAvatarId; size: number }) {
  const avatar = findProfileAvatar(id) ?? profileAvatars[0];
  const hair = hairstyles[avatar.id];
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <rect width="64" height="64" rx="17" fill={avatar.background} />
      {hair.back && <path d={hair.back} fill={avatar.hair} />}
      <path d="M8 58c1-8 8-12 16-14h16c8 2 15 6 16 14-3 4-7 6-12 6H20c-5 0-9-2-12-6z" fill={avatar.shirt} />
      <path d="M26 39h12v7c0 7-12 7-12 0z" fill={avatar.shade} />
      <path d="M20 28c-7-4-7 9 1 8m23-8c7-4 7 9-1 8" fill={avatar.shade} />
      <path d="M19 25c0-8 5-13 13-13s13 5 13 13v7c0 8-6 14-13 14s-13-6-13-14z" fill={avatar.skin} />
      <path d={hair.front} fill={avatar.hair} />
      <g fill="none" stroke="#302332" strokeLinecap="round">
        <path d="M25 31v1m14-1v1" strokeWidth="2" />
        <path d="M29 38q3 3 6 0" strokeWidth="1.4" />
        {id === "retrato-3" && <>
          <rect x="21" y="27.5" width="9" height="7" rx="2.5" strokeWidth="1.4" />
          <rect x="34" y="27.5" width="9" height="7" rx="2.5" strokeWidth="1.4" />
          <path d="M30 30.5h4" strokeWidth="1.4" />
        </>}
      </g>
      {id === "retrato-5" && <path d="M18 36v3m28-3v3" stroke="#ffd28a" strokeWidth="2" strokeLinecap="round" />}
    </svg>
  );
}
