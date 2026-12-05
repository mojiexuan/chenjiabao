// @ts-check
import withNuxt from './.nuxt/eslint.config.mjs'

/*
 * 项目自己的 ESLint 规则在这里叠加。
 * 基础配置由 @nuxt/eslint 在 nuxt prepare 时生成，包含 Vue / TypeScript 的推荐规则。
 */
export default withNuxt({
  rules: {
    /*
     * 全站统一写 <input /> / <img /> 这种显式自闭合，
     * 与代码现有风格一致（默认配置要求去掉斜杠）。
     */
    'vue/html-self-closing': [
      'error',
      { html: { void: 'always', normal: 'always', component: 'always' } },
    ],
    /*
     * 可选 prop 的缺省值统一由 withDefaults 或调用处的 ?? 处理，
     * 不在 prop 声明里再写一份 default —— 两处维护容易漂移。
     */
    'vue/require-default-prop': 'off',
  },
})
