export const profileAvatars = [
  { id: "retrato-1", label: "Pelo corto y camiseta azul", background: "#cbdff5", skin: "#c98357", shade: "#a96143", hair: "#272333", shirt: "#346894" },
  { id: "retrato-2", label: "Pelo rizado y camiseta verde", background: "#d1e9dc", skin: "#9d6048", shade: "#7e4537", hair: "#2d2223", shirt: "#3a775f" },
  { id: "retrato-3", label: "Pelo largo y gafas", background: "#f1d7cc", skin: "#edb697", shade: "#d6957b", hair: "#422a2c", shirt: "#a54f60" },
  { id: "retrato-4", label: "Pelo pelirrojo y camiseta ocre", background: "#f7e4b8", skin: "#f2c2a1", shade: "#dca184", hair: "#a74428", shirt: "#a76a36" },
  { id: "retrato-5", label: "Pelo recogido y pendientes", background: "#e1d8f0", skin: "#754638", shade: "#5d352e", hair: "#251e31", shirt: "#7156a0" },
] as const;

export type ProfileAvatarId = (typeof profileAvatars)[number]["id"];

export function findProfileAvatar(id: unknown) {
  return profileAvatars.find(avatar => avatar.id === id);
}
