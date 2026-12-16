///<reference types="svelte" />
;function $$render() {

   let label: string/*Ωignore_startΩ*/;label = __sveltets_2_any();label;/*Ωignore_endΩ*/
   let value: number/*Ωignore_startΩ*/;value = __sveltets_2_any();value;/*Ωignore_endΩ*/
   let update: (v: number, coalesce: boolean) => void/*Ωignore_startΩ*/;update = __sveltets_2_any();update;/*Ωignore_endΩ*/
   let disabled = false/*Ωignore_startΩ*/;disabled = __sveltets_2_any();disabled;/*Ωignore_endΩ*/
  let dragging = false
;
async () => {

 { svelteHTML.createElement("div", {  "class":`slide`,});disabled;
   { svelteHTML.createElement("div", { "class":`row`,}); { svelteHTML.createElement("span", {});label; } { svelteHTML.createElement("b", {});value;  } }
   { svelteHTML.createElement("input", {                         "type":`range`,"aria-label":label,disabled,"min":`0`,"max":`100`,"step":`1`,value,"on:pointerdown":() => (dragging = false),"on:pointerup":() => (dragging = false),"on:blur":() => (dragging = false),"style":'--progress:' + value + '%',"on:input":(e) => {
      update(+e.currentTarget.value, dragging)
      dragging = true
    },"on:change":() => (dragging = false),});}
 }
};
return { props: {label: label , value: value , update: update , disabled: disabled} as {label: string, value: number, update: (v: number, coalesce: boolean) => void, disabled?: typeof disabled}, exports: {}, bindings: "", slots: {}, events: {} }}
const Slider__SvelteComponent_ = __sveltets_2_isomorphic_component(__sveltets_2_with_any_event($$render()));
/*Ωignore_startΩ*/type Slider__SvelteComponent_ = InstanceType<typeof Slider__SvelteComponent_>;
/*Ωignore_endΩ*/export default Slider__SvelteComponent_;