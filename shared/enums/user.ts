/** 用户角色。数据库 pgEnum、JWT 校验、前端权限判断共用这一份。 */
export const USER_ROLES = ['super_admin', 'user'] as const

export type UserRole = (typeof USER_ROLES)[number]
