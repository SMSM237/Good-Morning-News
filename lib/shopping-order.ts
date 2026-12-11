import type { BriefingItem } from './briefing-types';
import type { ShoppingProfile } from './browser-state';

export function orderShopping(items: BriefingItem[], profile: ShoppingProfile): BriefingItem[] {
  const affinity = (item: BriefingItem) => {
    const age = profile.age.replace(' 이상', '');
    const gender = profile.gender === '남성' ? /남성|남자/u : profile.gender === '여성' ? /여성|여자/u : null;
    return (age && item.title.includes(age) ? 1 : 0) + (gender?.test(item.title) ? 1 : 0);
  };
  const groups = profile.interests.map(key => items.filter(item => item.category === key).sort((a,b) => affinity(b)-affinity(a)));
  const result: BriefingItem[] = [];
  for (let index=0; groups.some(group => group[index]); index++) {
    for (const group of groups) if (group[index]) result.push(group[index]);
  }
  return result;
}
