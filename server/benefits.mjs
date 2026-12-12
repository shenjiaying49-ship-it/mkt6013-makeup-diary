import { getShade } from './catalog.mjs';

const DEMO_TERMS = { minSpend: 1000, shippingFee: 12, maxClaims: 1 };
const DEMO_SPEND = new Map([
  ['demo-a', 1280],
  ['demo-b', 430],
]);
const campaignMonth = new Intl.DateTimeFormat('en', { timeZone: 'Asia/Shanghai', month: 'numeric' });

function previewShades() {
  // 生日配色固定为赤狐盘的 FOX TAIL + 口红 703；会员A已购，可直接预览/应用
  const eyes = getShade('tail');
  const lips = getShade('lip703');
  return [
    { slot: 'eyes', shadeId: 'tail', label: eyes.shade.label, hex: eyes.shade.hex, colorFamily: eyes.shade.colorFamily, productName: eyes.product.name },
    { slot: 'lips', shadeId: 'lip703', label: lips.shade.label, hex: lips.shade.hex, colorFamily: lips.shade.colorFamily, productName: lips.product.name },
  ];
}

function claimFor(member) {
  return {
    eligible: true,
    code: member.member_code ? `BD-${member.member_code}` : null,
    instructions: `生日配色与申领信息为课堂示例。每年限 ${DEMO_TERMS.maxClaims} 次，示例运费 ¥${DEMO_TERMS.shippingFee}。`,
  };
}

/**
 * 生日权益按课堂设定核对生日月份和示例累计消费。
 */
export function getBenefits(member, today = new Date()) {
  const demoTerms = { ...DEMO_TERMS, spend: DEMO_SPEND.get(member.id) ?? 0 };
  if (!member.birthday_month || !member.birthday_day) {
    return {
      eligible: false,
      status: 'missing_info',
      reason: '会员资料缺少生日信息，无法判断生日权益，请补全生日后再试。',
      birthday: null,
      birthdayHint: '补全生日资料后可查询生日月资格。',
      demoTerms,
      preview: null,
      claim: null,
    };
  }

  const month = member.birthday_month;
  const birthday = `${String(month).padStart(2, '0')}-${String(member.birthday_day).padStart(2, '0')}`;
  const birthdayHint = `生日月为 ${month} 月，当月可查询申领资格。`;
  const isBirthdayMonth = Number(campaignMonth.format(today)) === month;
  const eligible = isBirthdayMonth && demoTerms.spend >= demoTerms.minSpend;

  if (eligible) {
    return {
      eligible: true,
      status: 'eligible',
      reason: `现在是你的生日月，演示累计消费 ¥${demoTerms.spend}，已达到 ¥${demoTerms.minSpend} 的示例门槛。可预览生日配色。`,
      birthday,
      birthdayHint,
      demoTerms,
      preview: previewShades(),
      claim: claimFor(member),
    };
  }

  const reason = isBirthdayMonth
    ? `已到生日月。演示累计消费 ¥${demoTerms.spend}，距 ¥${demoTerms.minSpend} 的示例门槛还差 ¥${demoTerms.minSpend - demoTerms.spend}。`
    : `你的生日月是 ${month} 月。生日当月且演示累计消费达到 ¥${demoTerms.minSpend} 即可预览生日配色。`;
  return {
    eligible: false,
    status: 'not_eligible',
    reason,
    birthday,
    birthdayHint,
    demoTerms,
    preview: null,
    claim: null,
  };
}
