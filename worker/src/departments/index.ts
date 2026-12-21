// The thinking parts of the departments. Exported for the Worker and the tests.
import type { Departments } from '../../../contracts/departments.ts';
import { support } from './support.ts';
import { product } from './product.ts';
import { design } from './design.ts';
import { tests } from './tests.ts';
import { review } from './review.ts';
import { reply } from './reply.ts';
import { helpPage } from './helpPage.ts';
import { lesson } from './lesson.ts';

export const departments: Departments = {
  support, product, design, tests, review, reply, helpPage, lesson,
};
