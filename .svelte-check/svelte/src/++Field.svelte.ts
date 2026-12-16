///<reference types="svelte" />
;function $$render() {

   let label: string/*Ωignore_startΩ*/;label = __sveltets_2_any();label;/*Ωignore_endΩ*/
   let unit: string/*Ωignore_startΩ*/;unit = __sveltets_2_any();unit;/*Ωignore_endΩ*/
   let value: number/*Ωignore_startΩ*/;value = __sveltets_2_any();value;/*Ωignore_endΩ*/
   let min: number/*Ωignore_startΩ*/;min = __sveltets_2_any();min;/*Ωignore_endΩ*/
   let max: number/*Ωignore_startΩ*/;max = __sveltets_2_any();max;/*Ωignore_endΩ*/
   let disabled = false/*Ωignore_startΩ*/;disabled = __sveltets_2_any();disabled;/*Ωignore_endΩ*/
   let precision = 0
   let step = 1
   let change: (n: number) => void/*Ωignore_startΩ*/;change = __sveltets_2_any();change;/*Ωignore_endΩ*/
  function commit(e: Event) {
    const field = e.currentTarget as HTMLInputElement
    const n = Number(field.value.replace(',', '.'))
    if (field.value.trim() && Number.isFinite(n))
      change(+Math.min(max, Math.max(min, n)).toFixed(precision))
    field.value = String(+value.toFixed(precision))
  }
;
async () => {

 { svelteHTML.createElement("label", {  "class":`field`,});disabled;
   { svelteHTML.createElement("span", {});label; }
   { svelteHTML.createElement("span", { "class":`input`,});
     { svelteHTML.createElement("input", {                "type":`text`,"inputmode":`decimal`,disabled,"aria-label":label,"value":+value.toFixed(precision),"on:focus":(e) => e.currentTarget.select(),"on:change":commit,"on:keydown":(e) => {
        if (e.key === 'Enter') e.currentTarget.blur()
        if (e.key === 'Escape') {
          e.currentTarget.value = String(value)
          e.currentTarget.blur()
        }
        if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          e.preventDefault()
          change(
            // Width and height keep their own precision. Finer steps need rounding.
            +Math.max(
              min,
              Math.min(max, value + (e.key === 'ArrowUp' ? step : -step) * (e.shiftKey ? 10 : 1)),
            ).toFixed(Math.max(precision, 3)),
          )
        }
      },});} { svelteHTML.createElement("span", {});unit; }
   }
 }
};
return { props: {label: label , unit: unit , value: value , min: min , max: max , disabled: disabled , precision: precision , step: step , change: change} as {label: string, unit: string, value: number, min: number, max: number, disabled?: typeof disabled, precision?: typeof precision, step?: typeof step, change: (n: number) => void}, exports: {}, bindings: "", slots: {}, events: {} }}
const Field__SvelteComponent_ = __sveltets_2_isomorphic_component(__sveltets_2_with_any_event($$render()));
/*Ωignore_startΩ*/type Field__SvelteComponent_ = InstanceType<typeof Field__SvelteComponent_>;
/*Ωignore_endΩ*/export default Field__SvelteComponent_;