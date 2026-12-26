import {
  deleteUserRecord,
  getAdminUsers,
  getUserById,
  renameUser as renameUserInDb,
} from './users.repository'
import type { DeleteUserOutcome } from './users.types'

export function listAdminUsers(query: { page: number; limit: number; search?: string }) {
  const { page, limit, search } = query
  return getAdminUsers({ search, limit, offset: (page - 1) * limit })
}

export async function renameUser(id: number, name: string) {
  return renameUserInDb(id, name)
}

/**
 * 删除用户前的业务规则：
 * - 不能删当前登录的账号（入口接口已经拦过一次，这里再兜一层）；
 * - 超管不给删。数据库的部分唯一索引只保证「不能有两个」，
 *   管不了「不能删掉最后一个」，删完站点就再也没人能进后台。
 */
export async function deleteUserAccount(
  actorId: number,
  targetId: number,
): Promise<DeleteUserOutcome> {
  if (targetId === actorId) return 'self'

  const target = await getUserById(targetId)
  if (!target) return 'not-found'
  if (target.role === 'super_admin') return 'super-admin'

  await deleteUserRecord(targetId)
  return 'deleted'
}
