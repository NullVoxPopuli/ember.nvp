import { Preprocessor } from "content-tag";
import { removeTypes as removeTypesWithoutAccessors } from "babel-remove-types";
import { substringBytes } from "./buffer.js";

/**
 * Inspired by https://github.com/ember-cli/ember-cli/blob/8ea5b2e22d37805f5749a4917e0ef25fac3c9cda/lib/models/blueprint.js#L537
 * @param {*} extension
 * @param {*} code
 * @returns
 */
export async function removeTypes(extension, code) {
  // Nothing to transform (babel-remove-types throws on empty input)
  if (code.trim() === "") {
    return code;
  }

  if (extension === ".gts") {
    return await wrappedRemoveTypes(code, babelRemoveTypes);
  }

  if (extension === ".ts") {
    return await babelRemoveTypes(code);
  }

  return code;
}

/**
 * An `accessor` field, after its decorators and modifiers:
 * `@tracked accessor count: number = 0`
 */
const ACCESSOR =
  /^([ \t]*(?:@[\w.]+(?:\([^)\n]*\))?[ \t]+|(?:static|override|public|protected|private)[ \t]+)*)accessor[ \t]+(#?)(?=[\w$])/gm;

/**
 * babel-remove-types does not turn on babel's syntax for `accessor`,
 * so each accessor is a plain field while it runs.
 *
 * @param {string} code
 * @returns {Promise<string>}
 */
async function babelRemoveTypes(code) {
  let transformed = await removeTypesWithoutAccessors(code.replace(ACCESSOR, "$1$2__ACCESSOR__"));

  return transformed.replace(/(#?)__ACCESSOR__/g, "accessor $1");
}

/**
 * Support for removeTypes
 */

const preprocessor = new Preprocessor();
/**
 * Builds a class field placeholder for a template block.
 * @param {number} i index of the template occurrence
 */
function replacementClassMember(i = 0) {
  return `template = __TEMPLATE_TAG_${i}__;`;
}

/**
 * Builds an expression placeholder for a template block.
 * @param {number} i index of the template occurrence
 */
function replacementExpression(i = 0) {
  return `__TEMPLATE_TAG_${i}__`;
}

async function wrappedRemoveTypes(code = "", callback = babelRemoveTypes) {
  // Strip template tags
  const templateTagMatches = preprocessor.parse(code);
  let strippedCode = code;

  for (const [i, match] of templateTagMatches.entries()) {
    const templateTag = substringBytes(code, match.range.startByte, match.range.endByte);

    if (match.type === "class-member") {
      strippedCode = strippedCode.replace(templateTag, replacementClassMember(i));
    } else {
      strippedCode = strippedCode.replace(templateTag, replacementExpression(i));
    }
  }

  // Remove types
  const transformed = await callback(strippedCode);

  // Readd stripped template tags
  let transformedWithTemplateTag = transformed;

  for (const [i, match] of templateTagMatches.entries()) {
    const templateTag = substringBytes(code, match.range.startByte, match.range.endByte);

    if (match.type === "class-member") {
      transformedWithTemplateTag = transformedWithTemplateTag.replace(
        replacementClassMember(i),
        templateTag,
      );
    } else {
      // babel-remove-types uses prettier under the hood, and adds trailing `;` where allowed.
      // Restoring the template tags has to account for that:
      transformedWithTemplateTag = transformedWithTemplateTag.replace(
        `${replacementExpression(i)};`,
        templateTag,
      );
      transformedWithTemplateTag = transformedWithTemplateTag.replace(
        replacementExpression(i),
        templateTag,
      );
    }
  }

  return transformedWithTemplateTag;
}
