// 3D 매장 진열 정보. 상품 목록은 서버에서 받아 진열대(고정 위치)에 배치합니다.
import { departmentNames, type Department } from '../shared/exampleData.ts';
import type { Product } from './api.ts';

export type { Department };
export type Destination = Department | 'register' | 'entrance';
export type Package = 'tray' | 'wedge' | 'roll' | 'cup' | 'bag' | 'bar' | 'bottle' | 'can' | 'carton';

export const departmentOrder: Department[] = ['drinks', 'fresh', 'rescue', 'noodles', 'snacks', 'freezer'];
export const departments = departmentOrder.map(id => ({ id, ...departmentNames[id] }));

export type Item = {
  sku: string;
  name: string;
  label: string;
  department: Department;
  form: Package;
  color: string;
  art: number;
  price: number;
  size: string;
};

const forms = new Set<Package>(['tray', 'wedge', 'roll', 'cup', 'bag', 'bar', 'bottle', 'can', 'carton']);

export function toItem(product: Product): Item {
  const department = (departmentOrder as string[]).includes(product.department) ? product.department as Department : 'noodles';
  return {
    sku: product.sku, name: product.name, label: product.label, department,
    form: forms.has(product.form as Package) ? product.form as Package : 'bag',
    color: product.color, art: product.art, price: product.price, size: product.size,
  };
}
