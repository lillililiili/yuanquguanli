package com.hengyuan.park.m01system;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.hengyuan.park.common.api.BizException;
import com.hengyuan.park.common.api.ErrorCode;
import com.hengyuan.park.common.api.PageQuery;
import com.hengyuan.park.common.api.PageResult;
import com.hengyuan.park.common.log.LogTarget;
import com.hengyuan.park.m01system.DepartmentController.DepartmentView;
import com.hengyuan.park.m01system.DepartmentController.Option;
import com.hengyuan.park.m01system.DepartmentController.SaveRequest;
import com.hengyuan.park.m01system.Entities.Department;
import com.hengyuan.park.m01system.Entities.DepartmentMapper;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.stream.Collectors;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
class DepartmentService {
  private static final Map<String, String> SORTABLE =
      Map.of("sortNo", "sort_no", "name", "name", "createdAt", "created_at");
  private final DepartmentMapper mapper;

  DepartmentService(DepartmentMapper mapper) {
    this.mapper = mapper;
  }

  PageResult<DepartmentView> list(String keyword, PageQuery q) {
    Page<Department> page = q.toPage(SORTABLE, "sortNo");
    mapper.selectPage(page, Wrappers.<Department>query()
        .apply(keyword != null && !keyword.isBlank(), "position(lower({0}) in lower(name)) > 0",
            keyword == null ? "" : keyword.strip()));
    List<DepartmentView> views = views(page.getRecords());
    return new PageResult<>(views, page.getTotal(), page.getCurrent(), page.getSize());
  }

  private List<DepartmentView> views(List<Department> list) {
    if (list.isEmpty()) return List.of();
    Map<Long, Integer> counts = mapper.countUsers(list.stream().map(d -> d.id).toList()).stream()
        .collect(Collectors.toMap(DepartmentMapper.Count::id, DepartmentMapper.Count::total));
    List<Long> parentIds = list.stream().map(d -> d.parentId).filter(Objects::nonNull).distinct().toList();
    Map<Long, String> parents = parentIds.isEmpty() ? Map.of()
        : mapper.selectByIds(parentIds).stream().collect(Collectors.toMap(d -> d.id, d -> d.name));
    return list.stream().map(d -> new DepartmentView(d.id, d.name, d.parentId,
        d.parentId == null ? null : parents.get(d.parentId), d.sortNo, counts.getOrDefault(d.id, 0), d.createdAt)).toList();
  }

  List<Option> options() {
    return mapper.selectList(Wrappers.<Department>query().orderByAsc("sort_no", "id")).stream()
        .map(d -> new Option(d.id, d.name, d.parentId)).toList();
  }

  @Transactional
  DepartmentView save(Long id, SaveRequest q) {
    Department d = id == null ? new Department() : mapper.selectById(id);
    if (d == null) throw BizException.notFound();
    String name = q.name().strip();
    LogTarget.set("部门", name, id != null && !name.equals(d.name) ? "原名称：" + d.name : null);
    if (q.parentId() != null) {
      if (mapper.selectById(q.parentId()) == null) throw BizException.field("parentId", "上级部门不存在");
      if (id != null && mapper.selfAndAncestors(q.parentId()).contains(id)) {
        throw BizException.field("parentId", "不能放到自己或下级部门下面");
      }
    }
    d.name = name;
    d.parentId = q.parentId();
    d.sortNo = q.sortNo() == null ? 0 : q.sortNo();
    try {
      if (id == null) mapper.insert(d);
      else mapper.updateById(d);
    } catch (DuplicateKeyException e) {
      throw BizException.field(ErrorCode.DUPLICATE, "name", "这个上级下已有同名部门");
    }
    return views(List.of(d)).getFirst();
  }

  @Transactional
  void delete(long id) {
    Department d = mapper.selectOne(Wrappers.<Department>query().eq("id", id).last("FOR UPDATE"));
    if (d == null) throw BizException.notFound();
    LogTarget.set("部门", d.name, null);
    if (mapper.selectCount(Wrappers.<Department>query().eq("parent_id", id)) > 0) {
      throw new BizException(ErrorCode.WRONG_STATUS, "还有下级部门，先移走再删");
    }
    if (!mapper.countUsers(List.of(id)).isEmpty()) {
      throw new BizException(ErrorCode.WRONG_STATUS, "部门里还有人，先调走再删");
    }
    mapper.deleteById(id);
  }
}
